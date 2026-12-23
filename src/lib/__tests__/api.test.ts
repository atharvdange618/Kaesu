import { describe, expect, it, vi } from 'vitest';

import {
  ApiClientError,
  createApiClient,
  resolveApiBaseUrl,
  resolveLedgerSelection,
  type LedgerSummary,
} from '../api';
import { labelOfCategory } from '../categories';

interface CapturedCall {
  url: string;
  init: RequestInit | undefined;
}

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as unknown as Response;
}

function makeClient(handler: (call: CapturedCall) => Promise<Response>) {
  const calls: CapturedCall[] = [];
  const fetchFn = vi.fn((input: string, init?: RequestInit) => {
    const call: CapturedCall = { url: input, init };
    calls.push(call);
    return handler(call);
  });
  const client = createApiClient({
    baseUrl: 'http://api.test/',
    getToken: () => Promise.resolve('tok-123'),
    fetchFn,
    retryDelaysMs: [0, 0],
  });
  return { client, calls };
}

describe('resolveApiBaseUrl', () => {
  it('uses the explicit value and drops trailing slashes', () => {
    expect(resolveApiBaseUrl(' http://192.168.1.10:3001/ ', 'android')).toBe(
      'http://192.168.1.10:3001',
    );
  });

  it('routes Android emulator traffic to the host machine', () => {
    expect(resolveApiBaseUrl(undefined, 'android')).toBe('http://10.0.2.2:3001');
  });

  it('uses localhost off Android', () => {
    expect(resolveApiBaseUrl('', 'ios')).toBe('http://localhost:3001');
    expect(resolveApiBaseUrl(undefined, 'web')).toBe('http://localhost:3001');
  });
});

describe('api client', () => {
  it('reads the deletion preview and submits the selected successors', async () => {
    const preview = {
      pending: false,
      ledgers: [
        {
          id: 'flat',
          name: 'Flat 402',
          hasOtherMembers: true,
          successors: [{ id: 'meera', name: 'Meera' }],
        },
      ],
      openBalances: [{ id: 'flat', name: 'Flat 402', netPaise: -7500 }],
    };
    const { client, calls } = makeClient(({ init }) =>
      Promise.resolve(
        init?.method === 'POST' ? jsonResponse(202, { pending: true }) : jsonResponse(200, preview),
      ),
    );
    await expect(client.previewAccountDeletion()).resolves.toEqual(preview);
    const transfers = [{ ledgerId: 'flat', successorId: 'meera' }];
    await client.deleteAccount(transfers);
    expect(calls[1]?.url).toBe('http://api.test/account-deletion');
    expect(calls[1]?.init?.body).toBe(JSON.stringify({ transfers }));
  });

  it('syncs the user with the bearer token', async () => {
    const { client, calls } = makeClient(() =>
      Promise.resolve(
        jsonResponse(200, {
          user: { id: 'user1', name: 'Atharv', email: 'a@example.com', upiId: null },
        }),
      ),
    );

    const user = await client.syncUser();

    expect(user).toEqual({ id: 'user1', name: 'Atharv', email: 'a@example.com', upiId: null });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('http://api.test/auth/sync');
    expect(calls[0]?.init?.method).toBe('POST');
    const headers = calls[0]?.init?.headers as Record<string, string>;
    expect(headers.authorization).toBe('Bearer tok-123');
  });

  it('parses ledgers, balances and expenses', async () => {
    const { client } = makeClient((call) => {
      if (call.url.endsWith('/ledgers')) {
        return Promise.resolve(
          jsonResponse(200, {
            ledgers: [
              {
                id: 'l1',
                name: 'Flat 402',
                createdById: 'u1',
                status: 'active',
                memberCount: 2,
              },
            ],
          }),
        );
      }
      if (call.url.endsWith('/balances')) {
        return Promise.resolve(
          jsonResponse(200, {
            positions: [
              { userId: 'u1', name: 'Atharv', status: 'active', isFormer: false, netPaise: 500 },
              { userId: 'u2', name: 'Meera', status: 'active', isFormer: false, netPaise: -500 },
            ],
            transfers: [{ fromUserId: 'u2', toUserId: 'u1', amountPaise: 500 }],
          }),
        );
      }
      return Promise.resolve(
        jsonResponse(200, {
          expenses: [
            {
              id: 'e1',
              ledgerId: 'l1',
              paidById: 'u1',
              paidByName: 'Atharv',
              participantIds: ['u1', 'u2'],
              participants: [
                { userId: 'u1', sharePaise: 50000 },
                { userId: 'u2', sharePaise: 50000 },
              ],
              amountPaise: 100000,
              category: 'rent',
              note: 'December rent',
              happenedOn: '2026-12-05',
            },
          ],
        }),
      );
    });

    await expect(client.listLedgers()).resolves.toEqual([
      { id: 'l1', name: 'Flat 402', createdById: 'u1', status: 'active', memberCount: 2 },
    ]);
    const balances = await client.getBalances('l1');
    expect(balances.positions[0]?.netPaise).toBe(500);
    expect(balances.transfers).toEqual([{ fromUserId: 'u2', toUserId: 'u1', amountPaise: 500 }]);
    const expenses = await client.getExpenses('l1');
    expect(expenses[0]?.participantIds).toEqual(['u1', 'u2']);
    expect(expenses[0]?.participants).toEqual([
      { userId: 'u1', sharePaise: 50000 },
      { userId: 'u2', sharePaise: 50000 },
    ]);
    expect(expenses[0]?.paidByName).toBe('Atharv');
  });

  it('surfaces the server error message and status', async () => {
    const { client } = makeClient(() =>
      Promise.resolve(jsonResponse(401, { error: 'Unauthorized' })),
    );

    await expect(client.listLedgers()).rejects.toEqual(new ApiClientError(401, 'Unauthorized'));
  });

  it('opens a ledger from an older server that omits the creator', async () => {
    const { client } = makeClient(() =>
      Promise.resolve(
        jsonResponse(200, {
          ledgers: [{ id: 'l1', name: 'Flat 402', status: 'active', memberCount: 2 }],
        }),
      ),
    );

    await expect(client.listLedgers()).resolves.toEqual([
      { id: 'l1', name: 'Flat 402', status: 'active', memberCount: 2, createdById: null },
    ]);
  });

  it('falls back to a plain message when the error body is not JSON', async () => {
    const { client } = makeClient(() =>
      Promise.resolve({
        ok: false,
        status: 500,
        json: () => Promise.reject(new Error('nope')),
      } as unknown as Response),
    );

    await expect(client.listLedgers()).rejects.toEqual(
      new ApiClientError(500, 'The server ran into a problem. Try again in a moment.'),
    );
  });

  it('reports a network failure as status 0', async () => {
    const { client } = makeClient(() => Promise.reject(new Error('socket closed')));

    const error = await client.listLedgers().catch((thrown: unknown) => thrown);

    expect(error).toBeInstanceOf(ApiClientError);
    expect((error as ApiClientError).status).toBe(0);
    expect((error as ApiClientError).message).toContain('Could not reach the server');
  });

  it('times out a request the server never answers', async () => {
    const client = createApiClient({
      baseUrl: 'http://api.test',
      getToken: () => Promise.resolve('tok-123'),
      timeoutMs: 10,
      retryDelaysMs: [],
      fetchFn: (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new Error('aborted'));
          });
        }),
    });

    await expect(client.listLedgers()).rejects.toEqual(
      new ApiClientError(0, 'The server took too long to reply. Try again.'),
    );
  });

  it('retries a failed GET and returns the later success', async () => {
    let attempts = 0;
    const { client, calls } = makeClient(() => {
      attempts += 1;
      return Promise.resolve(
        attempts === 1 ? jsonResponse(500, { error: 'boom' }) : jsonResponse(200, { ledgers: [] }),
      );
    });

    await expect(client.listLedgers()).resolves.toEqual([]);
    expect(calls).toHaveLength(2);
  });

  it('does not retry a POST without an idempotency key', async () => {
    const { client, calls } = makeClient(() =>
      Promise.resolve(jsonResponse(500, { error: 'boom' })),
    );

    await expect(client.syncUser()).rejects.toEqual(new ApiClientError(500, 'boom'));
    expect(calls).toHaveLength(1);
  });

  it('rejects invalid keys without sending an unprotected create request', async () => {
    const { client, calls } = makeClient(() =>
      Promise.resolve(jsonResponse(500, { error: 'boom' })),
    );
    for (const key of ['', '   ', 'x'.repeat(129)]) {
      await expect(client.createLedger('House', key)).rejects.toEqual(
        new ApiClientError(400, 'Invalid Idempotency-Key.'),
      );
    }
    expect(calls).toHaveLength(0);
  });

  it('reuses the idempotency key across retries of a create', async () => {
    let attempts = 0;
    const { client, calls } = makeClient(() => {
      attempts += 1;
      return Promise.resolve(
        attempts === 1 ? jsonResponse(500, { error: 'boom' }) : jsonResponse(201, { id: 'e1' }),
      );
    });

    const created = await client.createExpense(
      'l1',
      {
        paidById: 'u1',
        participantIds: ['u1'],
        amountPaise: 1000,
        category: 'other',
        note: '',
        happenedOn: '2026-12-20',
      },
      'key-123',
    );
    expect(created).toEqual({ id: 'e1' });
    expect(calls).toHaveLength(2);
    for (const call of calls) {
      const headers = call.init?.headers as Record<string, string>;
      expect(headers['idempotency-key']).toBe('key-123');
    }
  });

  it('uses a different key for each restore action and honors a retry key', async () => {
    const { client, calls } = makeClient(() => Promise.resolve(jsonResponse(200, { id: 'e9' })));

    await expect(client.restoreExpense('l1', 'e9')).resolves.toEqual({ id: 'e9' });
    expect(calls[0]?.url).toBe('http://api.test/ledgers/l1/expenses/e9/restore');
    expect(calls[0]?.init?.method).toBe('POST');
    const headers = calls[0]?.init?.headers as Record<string, string>;
    expect(headers['idempotency-key']).toBeTruthy();
    await client.restoreExpense('l1', 'e9');
    const second = calls[1]?.init?.headers as Record<string, string>;
    expect(second['idempotency-key']).not.toBe(headers['idempotency-key']);
    await client.restoreExpense('l1', 'e9', 'restore-action');
    await client.restoreExpense('l1', 'e9', 'restore-action');
    for (const call of calls.slice(2)) {
      const requestHeaders = call.init?.headers as Record<string, string> | undefined;
      expect(requestHeaders?.['idempotency-key']).toBe('restore-action');
    }
  });

  it('creates an invite and returns the join link', async () => {
    const { client, calls } = makeClient(() =>
      Promise.resolve(
        jsonResponse(201, {
          id: 'inv-1',
          code: 'invite-code-123',
          url: 'kaesu://join/invite-code-123',
          expiresAt: '2026-12-22T10:00:00.000Z',
        }),
      ),
    );

    const invite = await client.createInvite('ledger 1');

    expect(invite).toEqual({
      id: 'inv-1',
      code: 'invite-code-123',
      url: 'kaesu://join/invite-code-123',
      expiresAt: '2026-12-22T10:00:00.000Z',
    });
    expect(calls[0]?.url).toBe('http://api.test/ledgers/ledger%201/invites');
    expect(calls[0]?.init?.method).toBe('POST');
  });

  it('lists invites with creator, dates, and reusable links', async () => {
    const { client, calls } = makeClient(() =>
      Promise.resolve(
        jsonResponse(200, {
          invites: [
            {
              id: 'inv-2',
              code: 'newer-code',
              url: 'kaesu://join/newer-code',
              createdById: 'u1',
              createdByName: 'Atharv',
              createdAt: '2026-12-16T10:00:00.000Z',
              expiresAt: '2026-12-23T10:00:00.000Z',
            },
            {
              id: 'inv-1',
              code: 'invite-code-123',
              url: 'kaesu://join/invite-code-123',
              createdById: 'u2',
              createdByName: 'Meera',
              createdAt: '2026-12-15T10:00:00.000Z',
              expiresAt: null,
            },
          ],
        }),
      ),
    );

    const invites = await client.listInvites('ledger 1');

    expect(invites).toEqual([
      {
        id: 'inv-2',
        code: 'newer-code',
        url: 'kaesu://join/newer-code',
        createdById: 'u1',
        createdByName: 'Atharv',
        createdAt: '2026-12-16T10:00:00.000Z',
        expiresAt: '2026-12-23T10:00:00.000Z',
      },
      {
        id: 'inv-1',
        code: 'invite-code-123',
        url: 'kaesu://join/invite-code-123',
        createdById: 'u2',
        createdByName: 'Meera',
        createdAt: '2026-12-15T10:00:00.000Z',
        expiresAt: null,
      },
    ]);
    expect(calls[0]?.url).toBe('http://api.test/ledgers/ledger%201/invites');
  });

  it('revokes an invite by id', async () => {
    const { client, calls } = makeClient(() =>
      Promise.resolve(jsonResponse(200, { id: 'inv-1', revokedAt: '2026-12-16T11:00:00.000Z' })),
    );

    const revoked = await client.revokeInvite('ledger 1', 'inv 1');

    expect(revoked).toEqual({ id: 'inv-1' });
    expect(calls[0]?.url).toBe('http://api.test/ledgers/ledger%201/invites/inv%201/revoke');
    expect(calls[0]?.init?.method).toBe('POST');
  });

  it('marks a member former with a PATCH body', async () => {
    const { client, calls } = makeClient(() =>
      Promise.resolve(
        jsonResponse(200, { userId: 'u2', status: 'former', leftAt: '2026-12-19T10:00:00.000Z' }),
      ),
    );

    const result = await client.markMemberFormer('ledger 1', 'u 2');

    expect(result).toEqual({ userId: 'u2' });
    expect(calls[0]?.url).toBe('http://api.test/ledgers/ledger%201/members/u%202');
    expect(calls[0]?.init?.method).toBe('PATCH');
    const rawBody: unknown = calls[0]?.init?.body;
    if (typeof rawBody !== 'string') {
      throw new Error('expected a JSON string body');
    }
    expect(JSON.parse(rawBody) as unknown).toEqual({ status: 'former' });
  });

  it('surfaces the conflict when a member is already former', async () => {
    const { client } = makeClient(() =>
      Promise.resolve(jsonResponse(409, { error: 'This member is already a former member' })),
    );

    await expect(client.markMemberFormer('l1', 'u2')).rejects.toEqual(
      new ApiClientError(409, 'This member is already a former member'),
    );
  });

  it('accepts an invite and returns the joined ledger', async () => {
    const { client, calls } = makeClient(() =>
      Promise.resolve(jsonResponse(201, { ledger: { id: 'l9', name: 'Flat 402' } })),
    );

    const ledger = await client.acceptInvite('invite-code-123');

    expect(ledger).toEqual({ id: 'l9', name: 'Flat 402' });
    expect(calls[0]?.url).toBe('http://api.test/invites/accept');
    expect(calls[0]?.init?.body).toBe(JSON.stringify({ code: 'invite-code-123' }));
  });

  it('surfaces the already-member conflict on accept', async () => {
    const { client } = makeClient(() =>
      Promise.resolve(jsonResponse(409, { error: 'Already a member of this ledger' })),
    );

    await expect(client.acceptInvite('invite-code-123')).rejects.toEqual(
      new ApiClientError(409, 'Already a member of this ledger'),
    );
  });

  it('posts an expense with integer paise and returns its id', async () => {
    const { client, calls } = makeClient(() => Promise.resolve(jsonResponse(201, { id: 'e9' })));

    const created = await client.createExpense('l1', {
      paidById: 'u1',
      participantIds: ['u1', 'u2'],
      amountPaise: 120050,
      category: 'groceries',
      note: 'Rice and oil',
      happenedOn: '2026-12-05',
    });

    expect(created).toEqual({ id: 'e9' });
    expect(calls[0]?.url).toBe('http://api.test/ledgers/l1/expenses');
    const rawBody: unknown = calls[0]?.init?.body;
    if (typeof rawBody !== 'string') {
      throw new Error('expected a JSON string body');
    }
    const parsedBody: unknown = JSON.parse(rawBody);
    expect(parsedBody).toEqual({
      paidById: 'u1',
      participantIds: ['u1', 'u2'],
      amountPaise: 120050,
      category: 'groceries',
      note: 'Rice and oil',
      happenedOn: '2026-12-05',
    });
  });

  it('sends the recurring due day when creating an expense as a monthly bill', async () => {
    const { client, calls } = makeClient(() => Promise.resolve(jsonResponse(201, { id: 'e11' })));

    await client.createExpense('l1', {
      paidById: 'u1',
      participantIds: ['u1', 'u2'],
      amountPaise: 120000,
      category: 'rent',
      note: 'Rent',
      happenedOn: '2026-12-05',
      recurring: { dueDay: 5 },
    });

    const rawBody: unknown = calls[0]?.init?.body;
    if (typeof rawBody !== 'string') {
      throw new Error('expected a JSON string body');
    }
    expect(JSON.parse(rawBody) as { recurring?: unknown }).toMatchObject({
      recurring: { dueDay: 5 },
    });
  });

  it('posts an expense with exact per-person shares', async () => {
    const { client, calls } = makeClient(() => Promise.resolve(jsonResponse(201, { id: 'e10' })));

    const created = await client.createExpense('l1', {
      paidById: 'u2',
      participants: [
        { userId: 'u1', sharePaise: 2500 },
        { userId: 'u2', sharePaise: 3500 },
        { userId: 'u3', sharePaise: 4000 },
      ],
      amountPaise: 10000,
      category: 'other',
      note: 'Shared bill',
      happenedOn: '2026-12-14',
    });

    expect(created).toEqual({ id: 'e10' });
    const rawBody: unknown = calls[0]?.init?.body;
    if (typeof rawBody !== 'string') {
      throw new Error('expected a JSON string body');
    }
    expect(JSON.parse(rawBody) as unknown).toEqual({
      paidById: 'u2',
      amountPaise: 10000,
      category: 'other',
      note: 'Shared bill',
      happenedOn: '2026-12-14',
      participants: [
        { userId: 'u1', sharePaise: 2500 },
        { userId: 'u2', sharePaise: 3500 },
        { userId: 'u3', sharePaise: 4000 },
      ],
    });
  });

  it('saves the signed-in user UPI ID', async () => {
    const { client, calls } = makeClient(() =>
      Promise.resolve(
        jsonResponse(200, {
          user: { id: 'user1', name: 'Atharv', email: 'a@example.com', upiId: 'atharv@okhdfc' },
        }),
      ),
    );

    const user = await client.setMyUpiId('atharv@okhdfc');

    expect(user.upiId).toBe('atharv@okhdfc');
    expect(calls[0]?.url).toBe('http://api.test/auth/upi-id');
    expect(calls[0]?.init?.method).toBe('PUT');
    expect(calls[0]?.init?.body).toBe(JSON.stringify({ upiId: 'atharv@okhdfc' }));
  });

  it('posts a settlement and returns its id', async () => {
    const { client, calls } = makeClient(() => Promise.resolve(jsonResponse(201, { id: 's9' })));

    const created = await client.createSettlement('l1', {
      fromUserId: 'u2',
      toUserId: 'u1',
      amountPaise: 30000,
      paidOn: '2026-12-14',
      note: 'settling groceries',
      utr: 'UTR123456',
    });

    expect(created).toEqual({ id: 's9' });
    expect(calls[0]?.url).toBe('http://api.test/ledgers/l1/settlements');
    const rawBody: unknown = calls[0]?.init?.body;
    if (typeof rawBody !== 'string') {
      throw new Error('expected a JSON string body');
    }
    const parsedBody: unknown = JSON.parse(rawBody);
    expect(parsedBody).toEqual({
      fromUserId: 'u2',
      toUserId: 'u1',
      amountPaise: 30000,
      paidOn: '2026-12-14',
      note: 'settling groceries',
      utr: 'UTR123456',
    });
  });

  it('sends an expense link for a share payment', async () => {
    const { client, calls } = makeClient(() => Promise.resolve(jsonResponse(201, { id: 's10' })));

    await client.createSettlement('l1', {
      fromUserId: 'u2',
      toUserId: 'u1',
      amountPaise: 5000,
      paidOn: '2026-12-19',
      note: 'my share',
      expenseId: 'e1',
    });

    const rawBody: unknown = calls[0]?.init?.body;
    expect(typeof rawBody === 'string' ? (JSON.parse(rawBody) as unknown) : null).toMatchObject({
      expenseId: 'e1',
    });
  });

  it('updates a settlement by id', async () => {
    const { client, calls } = makeClient(() => Promise.resolve(jsonResponse(200, { id: 's9' })));

    const updated = await client.updateSettlement('l1', 's9', {
      fromUserId: 'u2',
      toUserId: 'u1',
      amountPaise: 45000,
      paidOn: '2026-12-15',
      note: 'full share',
      utr: 'UTR999',
    });

    expect(updated).toEqual({ id: 's9' });
    expect(calls[0]?.url).toBe('http://api.test/ledgers/l1/settlements/s9');
    expect(calls[0]?.init?.method).toBe('PUT');
    const rawBody: unknown = calls[0]?.init?.body;
    if (typeof rawBody !== 'string') {
      throw new Error('expected a JSON string body');
    }
    expect(JSON.parse(rawBody) as unknown).toEqual({
      fromUserId: 'u2',
      toUserId: 'u1',
      amountPaise: 45000,
      paidOn: '2026-12-15',
      note: 'full share',
      utr: 'UTR999',
    });
  });

  it('deletes a settlement by id', async () => {
    const { client, calls } = makeClient(() => Promise.resolve(jsonResponse(200, { id: 's9' })));

    const deleted = await client.deleteSettlement('ledger 1', 'settle 9');

    expect(deleted).toEqual({ id: 's9' });
    expect(calls[0]?.url).toBe('http://api.test/ledgers/ledger%201/settlements/settle%209');
    expect(calls[0]?.init?.method).toBe('DELETE');
  });

  it('parses settlements with payer and payee names', async () => {
    const { client, calls } = makeClient(() =>
      Promise.resolve(
        jsonResponse(200, {
          settlements: [
            {
              id: 's1',
              ledgerId: 'l1',
              fromUserId: 'u2',
              toUserId: 'u1',
              fromUserName: 'Meera',
              toUserName: 'Atharv',
              amountPaise: 200000,
              paidOn: '2026-12-06',
              note: 'part rent',
              utr: 'UTR123456',
            },
          ],
        }),
      ),
    );

    const settlements = await client.getSettlements('l1');

    expect(settlements).toEqual([
      {
        id: 's1',
        ledgerId: 'l1',
        fromUserId: 'u2',
        toUserId: 'u1',
        fromUserName: 'Meera',
        toUserName: 'Atharv',
        amountPaise: 200000,
        paidOn: '2026-12-06',
        note: 'part rent',
        utr: 'UTR123456',
        expenseId: null,
      },
    ]);
    expect(calls[0]?.url).toBe('http://api.test/ledgers/l1/settlements');
  });

  it('puts an expense update with exact shares', async () => {
    const { client, calls } = makeClient(() => Promise.resolve(jsonResponse(200, { id: 'e9' })));

    const updated = await client.updateExpense('l1', 'e9', {
      paidById: 'u1',
      participants: [
        { userId: 'u1', sharePaise: 2500 },
        { userId: 'u2', sharePaise: 7500 },
      ],
      amountPaise: 10000,
      category: 'groceries',
      note: 'edited note',
      happenedOn: '2026-12-10',
    });

    expect(updated).toEqual({ id: 'e9' });
    expect(calls[0]?.url).toBe('http://api.test/ledgers/l1/expenses/e9');
    expect(calls[0]?.init?.method).toBe('PUT');
    const rawBody: unknown = calls[0]?.init?.body;
    if (typeof rawBody !== 'string') {
      throw new Error('expected a JSON string body');
    }
    expect(JSON.parse(rawBody) as unknown).toEqual({
      paidById: 'u1',
      amountPaise: 10000,
      category: 'groceries',
      note: 'edited note',
      happenedOn: '2026-12-10',
      participants: [
        { userId: 'u1', sharePaise: 2500 },
        { userId: 'u2', sharePaise: 7500 },
      ],
    });
  });

  it('deletes an expense by id', async () => {
    const { client, calls } = makeClient(() => Promise.resolve(jsonResponse(200, { id: 'e9' })));

    const deleted = await client.deleteExpense('ledger 1', 'exp 9');

    expect(deleted).toEqual({ id: 'e9' });
    expect(calls[0]?.url).toBe('http://api.test/ledgers/ledger%201/expenses/exp%209');
    expect(calls[0]?.init?.method).toBe('DELETE');
  });

  it('parses recurring templates, including null amounts and shares', async () => {
    const { client } = makeClient(() =>
      Promise.resolve(
        jsonResponse(200, {
          templates: [
            {
              id: 't1',
              ledgerId: 'l1',
              mode: 'fixed',
              dueDay: 5,
              amountPaise: 120000,
              splitMode: 'equal',
              paidById: 'u1',
              paidByName: 'Atharv',
              category: 'rent',
              note: 'rent',
              paused: false,
              participantIds: ['u1', 'u2'],
              participants: [
                { userId: 'u1', sharePaise: 60000 },
                { userId: 'u2', sharePaise: 60000 },
              ],
            },
            {
              id: 't2',
              ledgerId: 'l1',
              mode: 'variable',
              dueDay: 7,
              amountPaise: null,
              splitMode: 'equal',
              paidById: 'u2',
              paidByName: 'Meera',
              category: 'electricity',
              note: '',
              paused: true,
              participantIds: ['u2'],
              participants: [{ userId: 'u2', sharePaise: null }],
            },
          ],
        }),
      ),
    );

    const templates = await client.listTemplates('l1');

    expect(templates).toHaveLength(2);
    expect(templates[0]).toMatchObject({
      id: 't1',
      mode: 'fixed',
      dueDay: 5,
      amountPaise: 120000,
      paused: false,
      paidByName: 'Atharv',
    });
    expect(templates[0]?.participants.map((participant) => participant.sharePaise)).toEqual([
      60000, 60000,
    ]);
    expect(templates[1]).toMatchObject({
      id: 't2',
      mode: 'variable',
      amountPaise: null,
      paused: true,
    });
    expect(templates[1]?.participants[0]?.sharePaise).toBeNull();
  });

  it('rejects a template whose mode is not fixed or variable', async () => {
    const { client } = makeClient(() =>
      Promise.resolve(
        jsonResponse(200, {
          templates: [
            {
              id: 't1',
              ledgerId: 'l1',
              mode: 'sometimes',
              dueDay: 5,
              amountPaise: 100,
              splitMode: 'equal',
              paidById: 'u1',
              paidByName: 'Atharv',
              category: 'rent',
              note: '',
              paused: false,
              participantIds: ['u1'],
              participants: [{ userId: 'u1', sharePaise: 100 }],
            },
          ],
        }),
      ),
    );

    await expect(client.listTemplates('l1')).rejects.toBeInstanceOf(ApiClientError);
  });

  it('posts a fixed template payload and a variable one without an amount', async () => {
    const { client, calls } = makeClient((call) =>
      Promise.resolve(jsonResponse(call.init?.method === 'POST' ? 201 : 200, { id: 't1' })),
    );

    const fixed = await client.createTemplate('l1', {
      mode: 'fixed',
      dueDay: 5,
      amountPaise: 120000,
      splitMode: 'equal',
      paidById: 'u1',
      category: 'rent',
      note: 'rent',
      participantIds: ['u1', 'u2'],
    });
    expect(fixed).toEqual({ id: 't1' });
    expect(calls[0]?.url).toBe('http://api.test/ledgers/l1/templates');
    const fixedBody: unknown = calls[0]?.init?.body;
    if (typeof fixedBody !== 'string') {
      throw new Error('expected a JSON string body');
    }
    expect(JSON.parse(fixedBody) as unknown).toEqual({
      mode: 'fixed',
      dueDay: 5,
      amountPaise: 120000,
      splitMode: 'equal',
      paidById: 'u1',
      category: 'rent',
      note: 'rent',
      participantIds: ['u1', 'u2'],
    });

    await client.createTemplate('l1', {
      mode: 'variable',
      dueDay: 7,
      paidById: 'u2',
      category: 'electricity',
      note: '',
      participantIds: ['u2'],
    });
    const variableBody: unknown = calls[1]?.init?.body;
    if (typeof variableBody !== 'string') {
      throw new Error('expected a JSON string body');
    }
    expect(JSON.parse(variableBody) as unknown).not.toHaveProperty('amountPaise');
  });

  it('pauses and resumes a template', async () => {
    const { client, calls } = makeClient((call) =>
      Promise.resolve(
        jsonResponse(200, {
          id: 't1',
          paused: call.url.endsWith('/pause'),
        }),
      ),
    );

    const paused = await client.pauseTemplate('l1', 't1');
    const resumed = await client.resumeTemplate('l1', 't1');

    expect(paused).toEqual({ id: 't1', paused: true });
    expect(resumed).toEqual({ id: 't1', paused: false });
    expect(calls[0]?.url).toBe('http://api.test/ledgers/l1/templates/t1/pause');
    expect(calls[0]?.init?.method).toBe('POST');
    expect(calls[1]?.url).toBe('http://api.test/ledgers/l1/templates/t1/resume');
  });

  it('parses activity entries with snapshots and old-to-new changes', async () => {
    const { client, calls } = makeClient(() =>
      Promise.resolve(
        jsonResponse(200, {
          activity: [
            {
              id: 'a2',
              ledgerId: 'l1',
              actorId: 'u2',
              actorName: 'Meera',
              entityType: 'expense',
              entityId: 'e9',
              action: 'updated',
              snapshot: {
                id: 'e9',
                ledgerId: 'l1',
                paidById: 'u1',
                paidByName: 'Atharv',
                amountPaise: 10000,
                category: 'groceries',
                note: 'edited note',
                happenedOn: '2026-12-10',
                participants: [
                  { userId: 'u1', sharePaise: 2500 },
                  { userId: 'u2', sharePaise: 7500 },
                ],
              },
              changes: {
                amountPaise: { from: 100000, to: 10000 },
                note: { from: 'edit me', to: 'edited note' },
              },
              createdAt: '2026-12-16T10:00:00.000Z',
            },
            {
              id: 'a1',
              ledgerId: 'l1',
              actorId: 'u2',
              actorName: 'Meera',
              entityType: 'settlement',
              entityId: 's1',
              action: 'created',
              snapshot: {
                id: 's1',
                ledgerId: 'l1',
                fromUserId: 'u2',
                toUserId: 'u1',
                amountPaise: 30000,
                paidOn: '2026-12-14',
                note: 'settling groceries',
                utr: null,
              },
              changes: null,
              createdAt: '2026-12-14T10:00:00.000Z',
            },
          ],
        }),
      ),
    );

    const activity = await client.getActivity('l1');

    expect(calls[0]?.url).toBe('http://api.test/ledgers/l1/activity');
    expect(activity).toHaveLength(2);
    expect(activity[0]?.action).toBe('updated');
    expect(activity[0]?.changes?.amountPaise).toEqual({ from: 100000, to: 10000 });
    const expenseSnapshot = activity[0]?.snapshot;
    if (!expenseSnapshot || !('participants' in expenseSnapshot)) {
      throw new Error('expected an expense snapshot');
    }
    expect(expenseSnapshot.paidByName).toBe('Atharv');
    expect(activity[1]?.entityType).toBe('settlement');
    expect(activity[1]?.changes).toBeNull();
  });

  it('rejects a malformed activity snapshot', async () => {
    const { client } = makeClient(() =>
      Promise.resolve(
        jsonResponse(200, {
          activity: [
            {
              id: 'a1',
              ledgerId: 'l1',
              actorId: 'u2',
              actorName: 'Meera',
              entityType: 'expense',
              entityId: 'e9',
              action: 'updated',
              snapshot: { id: 'e9', amountPaise: 'lots' },
              changes: null,
              createdAt: '2026-12-16T10:00:00.000Z',
            },
          ],
        }),
      ),
    );

    await expect(client.getActivity('l1')).rejects.toBeInstanceOf(ApiClientError);
  });

  it('rejects a success reply with the wrong shape', async () => {
    const { client } = makeClient(() => Promise.resolve(jsonResponse(200, { ledgers: 'nope' })));

    await expect(client.listLedgers()).rejects.toBeInstanceOf(ApiClientError);
  });
});

describe('resolveLedgerSelection', () => {
  const ledgers: LedgerSummary[] = [
    { id: 'former-1', name: 'Old flat', createdById: 'u1', status: 'former', memberCount: 3 },
    { id: 'active-1', name: 'Flat 402', createdById: 'u1', status: 'active', memberCount: 4 },
    {
      id: 'active-2',
      name: 'Weekend flat',
      createdById: 'u2',
      status: 'active',
      memberCount: 2,
    },
  ];

  it('keeps the stored ledger, even a former one', () => {
    expect(resolveLedgerSelection(ledgers, 'active-2')?.id).toBe('active-2');
    expect(resolveLedgerSelection(ledgers, 'former-1')?.id).toBe('former-1');
  });

  it('falls back to the first active ledger for a stale or missing choice', () => {
    expect(resolveLedgerSelection(ledgers, 'gone')?.id).toBe('active-1');
    expect(resolveLedgerSelection(ledgers, null)?.id).toBe('active-1');
  });

  it('falls back to the first ledger when none are active, and null when there are none', () => {
    expect(resolveLedgerSelection([ledgers[0]], null)?.id).toBe('former-1');
    expect(resolveLedgerSelection([], 'anything')).toBeNull();
  });
});

describe('labelOfCategory', () => {
  it('labels locked categories and falls back to Other', () => {
    expect(labelOfCategory('rent')).toBe('Rent');
    expect(labelOfCategory('eating_out')).toBe('Eating out');
    expect(labelOfCategory('something_new')).toBe('Other');
  });
});
