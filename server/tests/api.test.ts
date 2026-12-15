import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { and, eq } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import { openDatabase, type OpenedDatabase } from '../src/db/client.js';
import { invites as invitesTable, memberships as membershipsTable } from '../src/db/schema.js';

const clerkUsers: Record<string, { name: string; email: string }> = {
  user1: { name: 'Atharv', email: 'atharv@example.com' },
  user2: { name: 'Meera', email: 'meera@example.com' },
  user3: { name: 'Outsider', email: 'outsider@example.com' },
};

const tokenToUserId: Record<string, string> = {
  'tok-user1': 'user1',
  'tok-user2': 'user2',
  'tok-user3': 'user3',
};

let opened: OpenedDatabase;
let server: Server;
let baseUrl = '';
let tempDir = '';

async function request(
  method: string,
  path: string,
  token: string | null,
  body?: unknown,
): Promise<{ status: number; json: unknown }> {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json: unknown = await response.json().catch(() => null);
  return { status: response.status, json };
}

beforeAll(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'kaesu-server-test-'));
  opened = openDatabase(join(tempDir, 'test.db'));
  const migrationsFolder = join(
    dirname(fileURLToPath(import.meta.url)),
    '..',
    'src',
    'db',
    'migrations',
  );
  migrate(opened.db, { migrationsFolder });

  const app = createApp({
    db: opened.db,
    verifyToken: async (token) => {
      const userId = tokenToUserId[token];
      if (!userId) {
        throw new Error('bad token');
      }
      return userId;
    },
    fetchClerkUser: async (userId) => {
      const profile = clerkUsers[userId];
      if (!profile) {
        throw new Error('no such clerk user');
      }
      return profile;
    },
  });

  server = app.listen(0);
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(() => {
  server.close();
  opened.sqlite.close();
  rmSync(tempDir, { recursive: true, force: true });
});

describe('kaesu server api', () => {
  let ledgerId = '';
  let inviteCode = '';

  it('answers health without auth', async () => {
    const res = await request('GET', '/health', null);
    expect(res.status).toBe(200);
    expect(res.json).toEqual({ status: 'ok' });
  });

  it('rejects requests without a valid bearer token', async () => {
    expect((await request('POST', '/ledgers', null, { name: 'Flat' })).status).toBe(401);
    expect((await request('POST', '/ledgers', 'bogus', { name: 'Flat' })).status).toBe(401);
  });

  it('syncs a clerk user into the mirror table', async () => {
    const res = await request('POST', '/auth/sync', 'tok-user1');
    expect(res.status).toBe(200);
    const user = (res.json as { user: { id: string; email: string } }).user;
    expect(user.id).toBe('user1');
    expect(user.email).toBe('atharv@example.com');
  });

  it('creates a ledger and lists it for the creator', async () => {
    await request('POST', '/auth/sync', 'tok-user2');
    await request('POST', '/auth/sync', 'tok-user3');

    const created = await request('POST', '/ledgers', 'tok-user1', { name: 'Flat 402' });
    expect(created.status).toBe(201);
    ledgerId = (created.json as { id: string }).id;
    expect(ledgerId).toBeTruthy();

    const list = await request('GET', '/ledgers', 'tok-user1');
    const ledgers = (list.json as { ledgers: Array<{ id: string; memberCount: number }> }).ledgers;
    expect(ledgers).toHaveLength(1);
    expect(ledgers[0]?.memberCount).toBe(1);
  });

  it('hides the ledger from non-members with 404', async () => {
    const res = await request('GET', `/ledgers/${ledgerId}`, 'tok-user3');
    expect(res.status).toBe(404);
  });

  it('invites a second member who accepts and joins', async () => {
    const invite = await request('POST', `/ledgers/${ledgerId}/invites`, 'tok-user1');
    expect(invite.status).toBe(201);
    inviteCode = (invite.json as { code: string }).code;
    // eslint-disable-next-line no-console
    expect(inviteCode.length).toBeGreaterThan(8);

    const accepted = await request('POST', '/invites/accept', 'tok-user2', { code: inviteCode });
    expect(accepted.status).toBe(201);

    const detail = await request('GET', `/ledgers/${ledgerId}`, 'tok-user2');
    const members = (detail.json as { members: Array<{ userId: string }> }).members;
    expect(members.map((member) => member.userId).sort()).toEqual(['user1', 'user2']);
  });

  it('rejects accepting the same invite twice as an active member', async () => {
    const res = await request('POST', '/invites/accept', 'tok-user2', { code: inviteCode });
    expect(res.status).toBe(409);
  });

  it('lists invites with reusable codes and a 7-day expiry', async () => {
    const res = await request('GET', `/ledgers/${ledgerId}/invites`, 'tok-user1');
    expect(res.status).toBe(200);
    const invites = (
      res.json as {
        invites: Array<{
          code: string;
          url: string;
          createdById: string;
          createdByName: string;
          createdAt: string;
          expiresAt: string;
        }>;
      }
    ).invites;
    expect(invites).toHaveLength(1);
    const invite = invites[0] as {
      code: string;
      url: string;
      createdById: string;
      createdByName: string;
      createdAt: string;
      expiresAt: string;
    };
    expect(invite.code).toBe(inviteCode);
    expect(invite.url).toBe(`kaesu://join/${inviteCode}`);
    expect(invite.createdById).toBe('user1');
    expect(invite.createdByName).toBe('Atharv');
    const ttlMs = Date.parse(invite.expiresAt) - Date.parse(invite.createdAt);
    expect(ttlMs).toBeGreaterThan(6.9 * 24 * 60 * 60 * 1000);
    expect(ttlMs).toBeLessThan(7.1 * 24 * 60 * 60 * 1000);
  });

  it('lets any active member list invites but hides them from non-members', async () => {
    expect((await request('GET', `/ledgers/${ledgerId}/invites`, 'tok-user2')).status).toBe(200);
    expect((await request('GET', `/ledgers/${ledgerId}/invites`, 'tok-user3')).status).toBe(404);
  });

  it('revokes an invite so its link stops working and it leaves the list', async () => {
    const created = await request('POST', `/ledgers/${ledgerId}/invites`, 'tok-user1');
    expect(created.status).toBe(201);
    const invite = created.json as { id: string; code: string; expiresAt: string };
    expect(Date.parse(invite.expiresAt)).toBeGreaterThan(Date.now());

    const outsider = await request(
      'POST',
      `/ledgers/${ledgerId}/invites/${invite.id}/revoke`,
      'tok-user3',
    );
    expect(outsider.status).toBe(404);

    const missing = await request(
      'POST',
      `/ledgers/${ledgerId}/invites/no-such-invite/revoke`,
      'tok-user1',
    );
    expect(missing.status).toBe(404);

    const revoked = await request(
      'POST',
      `/ledgers/${ledgerId}/invites/${invite.id}/revoke`,
      'tok-user2',
    );
    expect(revoked.status).toBe(200);

    const accepted = await request('POST', '/invites/accept', 'tok-user3', { code: invite.code });
    expect(accepted.status).toBe(404);

    const list = await request('GET', `/ledgers/${ledgerId}/invites`, 'tok-user1');
    const codes = (list.json as { invites: Array<{ code: string }> }).invites.map(
      (entry) => entry.code,
    );
    expect(codes).toEqual([inviteCode]);
  });

  it('rejects accepting an expired invite', async () => {
    opened.db
      .insert(invitesTable)
      .values({
        id: 'expired-invite-1',
        ledgerId,
        code: 'expired-test-code',
        createdById: 'user1',
        expiresAt: new Date(Date.now() - 1000),
      })
      .run();
    const res = await request('POST', '/invites/accept', 'tok-user3', {
      code: 'expired-test-code',
    });
    expect(res.status).toBe(404);
  });

  it('rejects an expense with a non-positive amount', async () => {
    const res = await request('POST', `/ledgers/${ledgerId}/expenses`, 'tok-user1', {
      paidById: 'user1',
      participantIds: ['user1', 'user2'],
      amountPaise: -5,
      category: 'rent',
      note: 'bad',
      happenedOn: '2026-12-05',
    });
    expect(res.status).toBe(400);
  });

  it('rejects an expense naming a non-member participant', async () => {
    const res = await request('POST', `/ledgers/${ledgerId}/expenses`, 'tok-user1', {
      paidById: 'user1',
      participantIds: ['user1', 'user3'],
      amountPaise: 1000,
      category: 'rent',
      note: 'bad',
      happenedOn: '2026-12-05',
    });
    expect(res.status).toBe(400);
  });

  it('records an expense and a settlement, then simplifies balances', async () => {
    const expense = await request('POST', `/ledgers/${ledgerId}/expenses`, 'tok-user1', {
      paidById: 'user1',
      participantIds: ['user1', 'user2'],
      amountPaise: 2400000,
      category: 'rent',
      note: 'December rent',
      happenedOn: '2026-12-05',
    });
    expect(expense.status).toBe(201);

    const settlement = await request('POST', `/ledgers/${ledgerId}/settlements`, 'tok-user2', {
      fromUserId: 'user2',
      toUserId: 'user1',
      amountPaise: 200000,
      paidOn: '2026-12-06',
      note: 'part rent',
      utr: 'UTR123456',
    });
    expect(settlement.status).toBe(201);

    const balances = await request('GET', `/ledgers/${ledgerId}/balances`, 'tok-user1');
    expect(balances.status).toBe(200);
    const body = balances.json as {
      positions: Array<{ userId: string; netPaise: number }>;
      transfers: Array<{ fromUserId: string; toUserId: string; amountPaise: number }>;
    };
    expect(body.positions.find((position) => position.userId === 'user1')?.netPaise).toBe(1000000);
    expect(body.positions.find((position) => position.userId === 'user2')?.netPaise).toBe(-1000000);
    expect(body.transfers).toEqual([
      { fromUserId: 'user2', toUserId: 'user1', amountPaise: 1000000 },
    ]);
  });

  it('saves a UPI ID and shows it on ledger members', async () => {
    const bad = await request('PUT', '/auth/upi-id', 'tok-user1', { upiId: 'not a handle' });
    expect(bad.status).toBe(400);

    const saved = await request('PUT', '/auth/upi-id', 'tok-user1', { upiId: 'atharv@okhdfc' });
    expect(saved.status).toBe(200);
    expect((saved.json as { user: { upiId: string } }).user.upiId).toBe('atharv@okhdfc');

    const detail = await request('GET', `/ledgers/${ledgerId}`, 'tok-user2');
    const members = (detail.json as { members: Array<{ userId: string; upiId: string }> }).members;
    expect(members.find((member) => member.userId === 'user1')?.upiId).toBe('atharv@okhdfc');
  });

  it('lists expenses with participant snapshots', async () => {
    const res = await request('GET', `/ledgers/${ledgerId}/expenses`, 'tok-user2');
    expect(res.status).toBe(200);
    const list = (res.json as { expenses: Array<{ participantIds: string[] }> }).expenses;
    expect(list).toHaveLength(1);
    expect(list[0]?.participantIds).toEqual(['user1', 'user2']);
  });

  it('lists settlements with payer and payee names', async () => {
    const res = await request('GET', `/ledgers/${ledgerId}/settlements`, 'tok-user2');
    expect(res.status).toBe(200);
    const settlements = (
      res.json as {
        settlements: Array<{
          fromUserName: string;
          toUserName: string;
          amountPaise: number;
          paidOn: string;
          note: string;
        }>;
      }
    ).settlements;
    expect(settlements).toHaveLength(1);
    expect(settlements[0]?.fromUserName).toBe('Meera');
    expect(settlements[0]?.toUserName).toBe('Atharv');
    expect(settlements[0]?.amountPaise).toBe(200000);
    expect(settlements[0]?.paidOn).toBe('2026-12-06');
    expect(settlements[0]?.note).toBe('part rent');
  });

  it('records exact shares and moves balances by those shares', async () => {
    const readNet = async (userId: string): Promise<number> => {
      const balances = await request('GET', `/ledgers/${ledgerId}/balances`, 'tok-user1');
      const positions = (
        balances.json as { positions: Array<{ userId: string; netPaise: number }> }
      ).positions;
      return positions.find((position) => position.userId === userId)?.netPaise ?? 0;
    };
    const beforeUser1 = await readNet('user1');
    const beforeUser2 = await readNet('user2');

    const created = await request('POST', `/ledgers/${ledgerId}/expenses`, 'tok-user1', {
      paidById: 'user1',
      participants: [
        { userId: 'user1', sharePaise: 2500 },
        { userId: 'user2', sharePaise: 7500 },
      ],
      amountPaise: 10000,
      category: 'other',
      note: 'exact shares check',
      happenedOn: '2026-12-07',
    });
    expect(created.status).toBe(201);

    expect((await readNet('user1')) - beforeUser1).toBe(7500);
    expect((await readNet('user2')) - beforeUser2).toBe(-7500);

    const res = await request('GET', `/ledgers/${ledgerId}/expenses`, 'tok-user1');
    const expenses = (
      res.json as {
        expenses: Array<{
          note: string;
          participants: Array<{ userId: string; sharePaise: number }>;
        }>;
      }
    ).expenses;
    expect(expenses.find((expense) => expense.note === 'exact shares check')?.participants).toEqual(
      [
        { userId: 'user1', sharePaise: 2500 },
        { userId: 'user2', sharePaise: 7500 },
      ],
    );
  });

  it('stores computed equal shares when participantIds are sent', async () => {
    const created = await request('POST', `/ledgers/${ledgerId}/expenses`, 'tok-user1', {
      paidById: 'user1',
      participantIds: ['user1', 'user2'],
      amountPaise: 10001,
      category: 'other',
      note: 'equal shares check',
      happenedOn: '2026-12-08',
    });
    expect(created.status).toBe(201);

    const res = await request('GET', `/ledgers/${ledgerId}/expenses`, 'tok-user1');
    const expenses = (
      res.json as {
        expenses: Array<{
          note: string;
          participants: Array<{ userId: string; sharePaise: number }>;
        }>;
      }
    ).expenses;
    expect(expenses.find((expense) => expense.note === 'equal shares check')?.participants).toEqual(
      [
        { userId: 'user1', sharePaise: 5001 },
        { userId: 'user2', sharePaise: 5000 },
      ],
    );
  });

  it('rejects exact shares that do not add up, duplicate, or include zero', async () => {
    const base = {
      paidById: 'user1',
      amountPaise: 10000,
      category: 'other',
      note: 'bad exact shares',
      happenedOn: '2026-12-09',
    };
    const sumMismatch = await request('POST', `/ledgers/${ledgerId}/expenses`, 'tok-user1', {
      ...base,
      participants: [
        { userId: 'user1', sharePaise: 6000 },
        { userId: 'user2', sharePaise: 3000 },
      ],
    });
    expect(sumMismatch.status).toBe(400);

    const duplicate = await request('POST', `/ledgers/${ledgerId}/expenses`, 'tok-user1', {
      ...base,
      participants: [
        { userId: 'user1', sharePaise: 5000 },
        { userId: 'user1', sharePaise: 5000 },
      ],
    });
    expect(duplicate.status).toBe(400);

    const zeroShare = await request('POST', `/ledgers/${ledgerId}/expenses`, 'tok-user1', {
      ...base,
      participants: [
        { userId: 'user1', sharePaise: 0 },
        { userId: 'user2', sharePaise: 10000 },
      ],
    });
    expect(zeroShare.status).toBe(400);
  });

  it('rejects sending both split modes, neither mode, or a non-member exact participant', async () => {
    const base = {
      paidById: 'user1',
      amountPaise: 10000,
      category: 'other',
      note: 'bad split payload',
      happenedOn: '2026-12-09',
    };
    const both = await request('POST', `/ledgers/${ledgerId}/expenses`, 'tok-user1', {
      ...base,
      participantIds: ['user1', 'user2'],
      participants: [
        { userId: 'user1', sharePaise: 5000 },
        { userId: 'user2', sharePaise: 5000 },
      ],
    });
    expect(both.status).toBe(400);

    const neither = await request('POST', `/ledgers/${ledgerId}/expenses`, 'tok-user1', {
      ...base,
    });
    expect(neither.status).toBe(400);

    const outsider = await request('POST', `/ledgers/${ledgerId}/expenses`, 'tok-user1', {
      ...base,
      participants: [
        { userId: 'user1', sharePaise: 5000 },
        { userId: 'user3', sharePaise: 5000 },
      ],
    });
    expect(outsider.status).toBe(400);
  });

  it('blocks former members from listing, creating, and revoking invites', async () => {
    const created = await request('POST', '/ledgers', 'tok-user3', { name: 'Former check' });
    expect(created.status).toBe(201);
    const formerLedgerId = (created.json as { id: string }).id;

    const invite = await request('POST', `/ledgers/${formerLedgerId}/invites`, 'tok-user3');
    expect(invite.status).toBe(201);
    const inviteBody = invite.json as { id: string; code: string };
    expect(
      (await request('POST', '/invites/accept', 'tok-user1', { code: inviteBody.code })).status,
    ).toBe(201);

    opened.db
      .update(membershipsTable)
      .set({ status: 'former' })
      .where(
        and(eq(membershipsTable.ledgerId, formerLedgerId), eq(membershipsTable.userId, 'user1')),
      )
      .run();

    expect((await request('GET', `/ledgers/${formerLedgerId}/invites`, 'tok-user1')).status).toBe(
      403,
    );
    expect((await request('POST', `/ledgers/${formerLedgerId}/invites`, 'tok-user1')).status).toBe(
      403,
    );
    expect(
      (
        await request(
          'POST',
          `/ledgers/${formerLedgerId}/invites/${inviteBody.id}/revoke`,
          'tok-user1',
        )
      ).status,
    ).toBe(403);
  });

  it('logs created activity for expenses and settlements', async () => {
    const res = await request('GET', `/ledgers/${ledgerId}/activity`, 'tok-user2');
    expect(res.status).toBe(200);
    const activity = (
      res.json as {
        activity: Array<{
          actorId: string;
          actorName: string;
          entityType: string;
          action: string;
        }>;
      }
    ).activity;
    const expenseCreated = activity.find(
      (entry) => entry.entityType === 'expense' && entry.action === 'created',
    );
    const settlementCreated = activity.find(
      (entry) => entry.entityType === 'settlement' && entry.action === 'created',
    );
    expect(expenseCreated?.actorId).toBe('user1');
    expect(expenseCreated?.actorName).toBe('Atharv');
    expect(settlementCreated?.actorId).toBe('user2');
  });

  it('hides activity and expense edits from non-members', async () => {
    expect((await request('GET', `/ledgers/${ledgerId}/activity`, 'tok-user3')).status).toBe(404);
    const listed = await request('GET', `/ledgers/${ledgerId}/expenses`, 'tok-user1');
    const target = (listed.json as { expenses: Array<{ id: string }> }).expenses[0];
    expect(target).toBeDefined();
    const body = {
      paidById: 'user1',
      participantIds: ['user1', 'user2'],
      amountPaise: 1000,
      category: 'other',
      note: 'outsider edit',
      happenedOn: '2026-12-05',
    };
    expect(
      (await request('PUT', `/ledgers/${ledgerId}/expenses/${target?.id}`, 'tok-user3', body))
        .status,
    ).toBe(404);
    expect(
      (await request('DELETE', `/ledgers/${ledgerId}/expenses/${target?.id}`, 'tok-user3')).status,
    ).toBe(404);
  });

  it('lets another member edit an expense and logs old to new', async () => {
    const created = await request('POST', `/ledgers/${ledgerId}/expenses`, 'tok-user1', {
      paidById: 'user1',
      participantIds: ['user1', 'user2'],
      amountPaise: 100000,
      category: 'groceries',
      note: 'edit me',
      happenedOn: '2026-12-10',
    });
    expect(created.status).toBe(201);
    const expenseId = (created.json as { id: string }).id;

    const readNet = async (userId: string): Promise<number> => {
      const balances = await request('GET', `/ledgers/${ledgerId}/balances`, 'tok-user1');
      const positions = (
        balances.json as { positions: Array<{ userId: string; netPaise: number }> }
      ).positions;
      return positions.find((position) => position.userId === userId)?.netPaise ?? 0;
    };
    const beforeUser1 = await readNet('user1');

    const edited = await request('PUT', `/ledgers/${ledgerId}/expenses/${expenseId}`, 'tok-user2', {
      paidById: 'user1',
      participants: [
        { userId: 'user1', sharePaise: 2500 },
        { userId: 'user2', sharePaise: 7500 },
      ],
      amountPaise: 10000,
      category: 'groceries',
      note: 'edited note',
      happenedOn: '2026-12-10',
    });
    expect(edited.status).toBe(200);
    expect((await readNet('user1')) - beforeUser1).toBe(-42500);

    const updatedEntries = async (): Promise<
      Array<{
        actorId: string;
        action: string;
        changes: Record<string, { from: unknown; to: unknown }> | null;
        snapshot: { note: string; amountPaise: number } | null;
      }>
    > => {
      const res = await request('GET', `/ledgers/${ledgerId}/activity`, 'tok-user1');
      const activity = (
        res.json as {
          activity: Array<{
            entityId: string;
            actorId: string;
            action: string;
            changes: Record<string, { from: unknown; to: unknown }> | null;
            snapshot: { note: string; amountPaise: number } | null;
          }>;
        }
      ).activity;
      return activity
        .filter((entry) => entry.entityId === expenseId)
        .map(({ actorId, action, changes, snapshot }) => ({ actorId, action, changes, snapshot }));
    };

    const afterEdit = await updatedEntries();
    const updated = afterEdit.find((entry) => entry.action === 'updated');
    expect(updated?.actorId).toBe('user2');
    expect(updated?.changes?.amountPaise).toEqual({ from: 100000, to: 10000 });
    expect(updated?.changes?.note).toEqual({ from: 'edit me', to: 'edited note' });
    expect(updated?.snapshot?.note).toBe('edited note');

    const noop = await request('PUT', `/ledgers/${ledgerId}/expenses/${expenseId}`, 'tok-user1', {
      paidById: 'user1',
      participants: [
        { userId: 'user1', sharePaise: 2500 },
        { userId: 'user2', sharePaise: 7500 },
      ],
      amountPaise: 10000,
      category: 'groceries',
      note: 'edited note',
      happenedOn: '2026-12-10',
    });
    expect(noop.status).toBe(200);
    expect(await updatedEntries()).toEqual(afterEdit);

    const beforeDeleteUser1 = await readNet('user1');
    const deleted = await request(
      'DELETE',
      `/ledgers/${ledgerId}/expenses/${expenseId}`,
      'tok-user1',
    );
    expect(deleted.status).toBe(200);
    expect((await readNet('user1')) - beforeDeleteUser1).toBe(-7500);

    const afterDelete = await updatedEntries();
    const deletedEntry = afterDelete.find((entry) => entry.action === 'deleted');
    expect(deletedEntry?.snapshot?.amountPaise).toBe(10000);
    expect(deletedEntry?.snapshot?.note).toBe('edited note');

    const listed = await request('GET', `/ledgers/${ledgerId}/expenses`, 'tok-user1');
    const ids = (listed.json as { expenses: Array<{ id: string }> }).expenses.map(
      (expense) => expense.id,
    );
    expect(ids).not.toContain(expenseId);

    expect(
      (await request('DELETE', `/ledgers/${ledgerId}/expenses/${expenseId}`, 'tok-user1')).status,
    ).toBe(404);
  });

  it('keeps a former participant on an expense editable by active members only', async () => {
    const createdLedger = await request('POST', '/ledgers', 'tok-user3', { name: 'Edit rules' });
    const editLedgerId = (createdLedger.json as { id: string }).id;

    const joinAs = async (token: string): Promise<void> => {
      const invite = await request('POST', `/ledgers/${editLedgerId}/invites`, 'tok-user3');
      const code = (invite.json as { code: string }).code;
      expect((await request('POST', '/invites/accept', token, { code })).status).toBe(201);
    };
    await joinAs('tok-user1');
    await joinAs('tok-user2');

    const expense = await request('POST', `/ledgers/${editLedgerId}/expenses`, 'tok-user3', {
      paidById: 'user3',
      participants: [
        { userId: 'user3', sharePaise: 4000 },
        { userId: 'user1', sharePaise: 3000 },
        { userId: 'user2', sharePaise: 3000 },
      ],
      amountPaise: 10000,
      category: 'rent',
      note: 'former edit check',
      happenedOn: '2026-12-11',
    });
    expect(expense.status).toBe(201);
    const expenseId = (expense.json as { id: string }).id;

    opened.db
      .update(membershipsTable)
      .set({ status: 'former' })
      .where(and(eq(membershipsTable.ledgerId, editLedgerId), eq(membershipsTable.userId, 'user2')))
      .run();

    // An active member may keep the former participant and change the amount.
    const kept = await request(
      'PUT',
      `/ledgers/${editLedgerId}/expenses/${expenseId}`,
      'tok-user3',
      {
        paidById: 'user3',
        participants: [
          { userId: 'user3', sharePaise: 4800 },
          { userId: 'user1', sharePaise: 3600 },
          { userId: 'user2', sharePaise: 3600 },
        ],
        amountPaise: 12000,
        category: 'rent',
        note: 'former edit check',
        happenedOn: '2026-12-11',
      },
    );
    expect(kept.status).toBe(200);

    // Removing the former participant works, but adding them back does not.
    const removed = await request(
      'PUT',
      `/ledgers/${editLedgerId}/expenses/${expenseId}`,
      'tok-user1',
      {
        paidById: 'user3',
        participants: [
          { userId: 'user3', sharePaise: 6000 },
          { userId: 'user1', sharePaise: 6000 },
        ],
        amountPaise: 12000,
        category: 'rent',
        note: 'former edit check',
        happenedOn: '2026-12-11',
      },
    );
    expect(removed.status).toBe(200);

    const reAdded = await request(
      'PUT',
      `/ledgers/${editLedgerId}/expenses/${expenseId}`,
      'tok-user3',
      {
        paidById: 'user3',
        participants: [
          { userId: 'user3', sharePaise: 4000 },
          { userId: 'user1', sharePaise: 4000 },
          { userId: 'user2', sharePaise: 4000 },
        ],
        amountPaise: 12000,
        category: 'rent',
        note: 'former edit check',
        happenedOn: '2026-12-11',
      },
    );
    expect(reAdded.status).toBe(400);

    // The former member cannot edit at all.
    const byFormer = await request(
      'PUT',
      `/ledgers/${editLedgerId}/expenses/${expenseId}`,
      'tok-user2',
      {
        paidById: 'user3',
        participantIds: ['user3', 'user1'],
        amountPaise: 12000,
        category: 'rent',
        note: 'former edit check',
        happenedOn: '2026-12-11',
      },
    );
    expect(byFormer.status).toBe(403);
  });
});
