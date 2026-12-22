import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { and, eq } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { createApp } from '../src/app.js';
import { openDatabase, type OpenedDatabase } from '../src/db/client.js';
import {
  invites as invitesTable,
  memberships as membershipsTable,
  pushTokens as pushTokensTable,
  templateRuns as templateRunsTable,
} from '../src/db/schema.js';
import { runDueTemplates } from '../src/services/recurring.js';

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
  extraHeaders?: Record<string, string>,
): Promise<{ status: number; json: unknown }> {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...extraHeaders,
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
    expect((invite.json as { url: string }).url).toBe(
      `https://kaesu.atharvdange.com/join/${inviteCode}`,
    );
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
    expect(invite.url).toBe(`https://kaesu.atharvdange.com/join/${inviteCode}`);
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

  it('edits and deletes a settlement with old-to-new activity and balance updates', async () => {
    const created = await request('POST', `/ledgers/${ledgerId}/settlements`, 'tok-user2', {
      fromUserId: 'user2',
      toUserId: 'user1',
      amountPaise: 50000,
      paidOn: '2026-12-07',
      note: 'settle edit me',
    });
    expect(created.status).toBe(201);
    const settlementId = (created.json as { id: string }).id;

    const readNet = async (userId: string): Promise<number> => {
      const balances = await request('GET', `/ledgers/${ledgerId}/balances`, 'tok-user1');
      const positions = (
        balances.json as { positions: Array<{ userId: string; netPaise: number }> }
      ).positions;
      return positions.find((position) => position.userId === userId)?.netPaise ?? 0;
    };
    const readActivity = async (): Promise<
      Array<{
        entityId: string;
        actorId: string;
        entityType: string;
        action: string;
        changes: Record<string, { from: unknown; to: unknown }> | null;
        snapshot: Record<string, unknown> | null;
      }>
    > => {
      const res = await request('GET', `/ledgers/${ledgerId}/activity`, 'tok-user1');
      return (res.json as { activity: Array<never> }).activity;
    };

    const beforeEdit = await readNet('user1');
    const editBody = {
      fromUserId: 'user2',
      toUserId: 'user1',
      amountPaise: 75000,
      paidOn: '2026-12-08',
      note: 'edited settlement',
      utr: 'UTR999',
    };
    expect(
      (
        await request(
          'PUT',
          `/ledgers/${ledgerId}/settlements/${settlementId}`,
          'tok-user3',
          editBody,
        )
      ).status,
    ).toBe(404);
    const edited = await request(
      'PUT',
      `/ledgers/${ledgerId}/settlements/${settlementId}`,
      'tok-user1',
      editBody,
    );
    expect(edited.status).toBe(200);
    expect(edited.json).toEqual({ id: settlementId });
    expect((await readNet('user1')) - beforeEdit).toBe(-25000);

    const updated = (await readActivity()).find(
      (entry) =>
        entry.entityType === 'settlement' &&
        entry.entityId === settlementId &&
        entry.action === 'updated',
    );
    expect(updated?.actorId).toBe('user1');
    expect(updated?.changes).toEqual({
      amountPaise: { from: 50000, to: 75000 },
      paidOn: { from: '2026-12-07', to: '2026-12-08' },
      note: { from: 'settle edit me', to: 'edited settlement' },
      utr: { from: null, to: 'UTR999' },
    });
    expect(updated?.snapshot?.amountPaise).toBe(75000);
    expect(updated?.snapshot?.utr).toBe('UTR999');

    // Saving identical fields succeeds without adding another activity row.
    const unchanged = await request(
      'PUT',
      `/ledgers/${ledgerId}/settlements/${settlementId}`,
      'tok-user1',
      editBody,
    );
    expect(unchanged.status).toBe(200);
    expect(
      (await readActivity()).filter(
        (entry) => entry.entityId === settlementId && entry.action === 'updated',
      ),
    ).toHaveLength(1);

    const beforeDelete = await readNet('user1');
    expect(
      (await request('DELETE', `/ledgers/${ledgerId}/settlements/${settlementId}`, 'tok-user3'))
        .status,
    ).toBe(404);
    const deleted = await request(
      'DELETE',
      `/ledgers/${ledgerId}/settlements/${settlementId}`,
      'tok-user2',
    );
    expect(deleted.status).toBe(200);
    expect(deleted.json).toEqual({ id: settlementId });
    expect((await readNet('user1')) - beforeDelete).toBe(75000);

    const deletedEntry = (await readActivity()).find(
      (entry) =>
        entry.entityType === 'settlement' &&
        entry.entityId === settlementId &&
        entry.action === 'deleted',
    );
    expect(deletedEntry?.actorId).toBe('user2');
    expect(deletedEntry?.snapshot?.amountPaise).toBe(75000);
    expect(deletedEntry?.snapshot?.note).toBe('edited settlement');

    const listed = await request('GET', `/ledgers/${ledgerId}/settlements`, 'tok-user1');
    const ids = (listed.json as { settlements: Array<{ id: string }> }).settlements.map(
      (settlement) => settlement.id,
    );
    expect(ids).not.toContain(settlementId);
    expect(
      (await request('DELETE', `/ledgers/${ledgerId}/settlements/${settlementId}`, 'tok-user2'))
        .status,
    ).toBe(404);
    expect(
      (
        await request(
          'PUT',
          `/ledgers/${ledgerId}/settlements/${settlementId}`,
          'tok-user2',
          editBody,
        )
      ).status,
    ).toBe(404);
  });

  it('limits former members to editing or deleting settlements they are part of', async () => {
    const created = await request('POST', '/ledgers', 'tok-user3', { name: 'Former settle' });
    expect(created.status).toBe(201);
    const formerLedgerId = (created.json as { id: string }).id;
    for (const token of ['tok-user1', 'tok-user2']) {
      const invite = await request('POST', `/ledgers/${formerLedgerId}/invites`, 'tok-user3');
      const inviteBody = invite.json as { code: string };
      expect(
        (await request('POST', '/invites/accept', token, { code: inviteBody.code })).status,
      ).toBe(201);
    }
    opened.db
      .update(membershipsTable)
      .set({ status: 'former' })
      .where(
        and(eq(membershipsTable.ledgerId, formerLedgerId), eq(membershipsTable.userId, 'user1')),
      )
      .run();

    const own = await request('POST', `/ledgers/${formerLedgerId}/settlements`, 'tok-user1', {
      fromUserId: 'user1',
      toUserId: 'user3',
      amountPaise: 10000,
      paidOn: '2026-12-09',
      note: 'my share',
    });
    expect(own.status).toBe(201);
    const ownId = (own.json as { id: string }).id;

    const others = await request('POST', `/ledgers/${formerLedgerId}/settlements`, 'tok-user2', {
      fromUserId: 'user2',
      toUserId: 'user3',
      amountPaise: 20000,
      paidOn: '2026-12-09',
      note: 'not theirs',
    });
    expect(others.status).toBe(201);
    const othersId = (others.json as { id: string }).id;
    const othersBody = {
      fromUserId: 'user2',
      toUserId: 'user3',
      amountPaise: 25000,
      paidOn: '2026-12-09',
      note: 'not theirs either',
    };
    expect(
      (
        await request(
          'PUT',
          `/ledgers/${formerLedgerId}/settlements/${othersId}`,
          'tok-user1',
          othersBody,
        )
      ).status,
    ).toBe(403);
    expect(
      (await request('DELETE', `/ledgers/${formerLedgerId}/settlements/${othersId}`, 'tok-user1'))
        .status,
    ).toBe(403);

    const ownBody = {
      fromUserId: 'user1',
      toUserId: 'user3',
      amountPaise: 12000,
      paidOn: '2026-12-09',
      note: 'my share edited',
    };
    expect(
      (
        await request(
          'PUT',
          `/ledgers/${formerLedgerId}/settlements/${ownId}`,
          'tok-user1',
          ownBody,
        )
      ).status,
    ).toBe(200);
    // A former member cannot reassign their settlement to other people.
    expect(
      (
        await request('PUT', `/ledgers/${formerLedgerId}/settlements/${ownId}`, 'tok-user1', {
          fromUserId: 'user2',
          toUserId: 'user3',
          amountPaise: 12000,
          paidOn: '2026-12-09',
        })
      ).status,
    ).toBe(403);
    expect(
      (await request('DELETE', `/ledgers/${formerLedgerId}/settlements/${ownId}`, 'tok-user1'))
        .status,
    ).toBe(200);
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

  describe('marking members former (D-018)', () => {
    async function makeLedgerWithMember(name: string): Promise<string> {
      const created = await request('POST', '/ledgers', 'tok-user3', { name });
      const id = (created.json as { id: string }).id;
      const invite = await request('POST', `/ledgers/${id}/invites`, 'tok-user3');
      const code = (invite.json as { code: string }).code;
      expect((await request('POST', '/invites/accept', 'tok-user1', { code })).status).toBe(201);
      return id;
    }

    it('marks another member former and pauses the templates that member pays', async () => {
      const id = await makeLedgerWithMember('D-018 Flat');
      const template = await request('POST', `/ledgers/${id}/templates`, 'tok-user1', {
        mode: 'fixed',
        dueDay: 5,
        amountPaise: 120000,
        splitMode: 'equal',
        paidById: 'user1',
        category: 'rent',
        note: 'rent',
        participantIds: ['user1', 'user3'],
      });
      expect(template.status).toBe(201);

      const marked = await request('PATCH', `/ledgers/${id}/members/user1`, 'tok-user3', {
        status: 'former',
      });
      expect(marked.status).toBe(200);
      const body = marked.json as { userId: string; status: string; leftAt: string };
      expect(body.userId).toBe('user1');
      expect(body.status).toBe('former');
      expect(Number.isNaN(Date.parse(body.leftAt))).toBe(false);

      const detail = await request('GET', `/ledgers/${id}`, 'tok-user3');
      const members = (
        detail.json as {
          members: Array<{ userId: string; status: string }>;
        }
      ).members;
      expect(members.find((member) => member.userId === 'user1')?.status).toBe('former');
      expect(members.find((member) => member.userId === 'user3')?.status).toBe('active');

      const list = await request('GET', `/ledgers/${id}/templates`, 'tok-user3');
      const items = (list.json as { templates: Array<{ paused: boolean }> }).templates;
      expect(items).toHaveLength(1);
      expect(items[0]?.paused).toBe(true);
    });

    it('rejects a repeat, a bad body, and a target outside the ledger', async () => {
      const id = await makeLedgerWithMember('D-018 Checks');
      expect(
        (await request('PATCH', `/ledgers/${id}/members/user2`, 'tok-user3', { status: 'former' }))
          .status,
      ).toBe(404);
      expect(
        (
          await request('PATCH', `/ledgers/${id}/members/user99`, 'tok-user3', {
            status: 'former',
          })
        ).status,
      ).toBe(404);
      expect(
        (await request('PATCH', `/ledgers/${id}/members/user1`, 'tok-user3', { status: 'active' }))
          .status,
      ).toBe(400);

      const first = await request('PATCH', `/ledgers/${id}/members/user1`, 'tok-user3', {
        status: 'former',
      });
      expect(first.status).toBe(200);
      const second = await request('PATCH', `/ledgers/${id}/members/user1`, 'tok-user3', {
        status: 'former',
      });
      expect(second.status).toBe(409);
    });

    it('lets a member leave alone but blocks a former member from removing others', async () => {
      const created = await request('POST', '/ledgers', 'tok-user3', { name: 'D-018 Leave' });
      const id = (created.json as { id: string }).id;
      const invite = await request('POST', `/ledgers/${id}/invites`, 'tok-user3');
      const code = (invite.json as { code: string }).code;
      await request('POST', '/invites/accept', 'tok-user1', { code });

      const left = await request('PATCH', `/ledgers/${id}/members/user1`, 'tok-user1', {
        status: 'former',
      });
      expect(left.status).toBe(200);

      // The leaver keeps the ledger and its balances, just flagged former.
      const detail = await request('GET', `/ledgers/${id}`, 'tok-user1');
      expect(detail.status).toBe(200);
      const balances = await request('GET', `/ledgers/${id}/balances`, 'tok-user1');
      expect(balances.status).toBe(200);

      const removed = await request('PATCH', `/ledgers/${id}/members/user3`, 'tok-user1', {
        status: 'former',
      });
      expect(removed.status).toBe(403);
    });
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

  it('replays the first response for a repeated idempotency key', async () => {
    const headers = { 'Idempotency-Key': 'test-key-expense-1' };
    const body = {
      paidById: 'user1',
      participantIds: ['user1', 'user2'],
      amountPaise: 12345,
      category: 'groceries',
      note: 'idempotent note',
      happenedOn: '2026-12-12',
    };

    const [first, second] = await Promise.all([
      request('POST', `/ledgers/${ledgerId}/expenses`, 'tok-user1', body, headers),
      request('POST', `/ledgers/${ledgerId}/expenses`, 'tok-user1', body, headers),
    ]);
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect((second.json as { id: string }).id).toBe((first.json as { id: string }).id);

    const listed = await request('GET', `/ledgers/${ledgerId}/expenses`, 'tok-user1');
    const matching = (listed.json as { expenses: Array<{ note: string }> }).expenses.filter(
      (expense) => expense.note === 'idempotent note',
    );
    expect(matching).toHaveLength(1);

    const conflict = await request(
      'POST',
      `/ledgers/${ledgerId}/settlements`,
      'tok-user1',
      {
        fromUserId: 'user1',
        toUserId: 'user2',
        amountPaise: 100,
        paidOn: '2026-12-12',
        note: 'wrong path',
      },
      headers,
    );
    expect(conflict.status).toBe(409);

    const changed = await request(
      'POST',
      `/ledgers/${ledgerId}/expenses`,
      'tok-user1',
      {
        ...body,
        amountPaise: 23456,
      },
      headers,
    );
    expect(changed.status).toBe(409);
  });

  it('rejects legacy replay records with unknown request bodies without creating another expense', async () => {
    const path = `/ledgers/${ledgerId}/expenses`;
    const body = {
      paidById: 'user1',
      participantIds: ['user1', 'user2'],
      amountPaise: 1000,
      category: 'groceries',
      note: 'legacy replay test',
      happenedOn: '2026-12-12',
    };
    const headers = { 'Idempotency-Key': 'legacy-key' };
    expect((await request('POST', path, 'tok-user1', body, headers)).status).toBe(201);
    opened.sqlite
      .prepare('UPDATE idempotency_keys SET request_hash = NULL WHERE user_id = ? AND key = ?')
      .run('user1', 'legacy-key');
    expect((await request('POST', path, 'tok-user1', body, headers)).status).toBe(409);
    const listed = await request('GET', path, 'tok-user1');
    expect(
      (listed.json as { expenses: Array<{ note: string }> }).expenses.filter(
        (entry) => entry.note === body.note,
      ),
    ).toHaveLength(1);
  });

  it('rolls back an expense when writing the idempotency record fails', async () => {
    const path = `/ledgers/${ledgerId}/expenses`;
    const body = {
      paidById: 'user1',
      participantIds: ['user1', 'user2'],
      amountPaise: 1000,
      category: 'groceries',
      note: 'atomic idempotency test',
      happenedOn: '2026-12-12',
    };
    const headers = { 'Idempotency-Key': 'atomic-key' };
    opened.sqlite.exec(
      "CREATE TRIGGER fail_key BEFORE INSERT ON idempotency_keys BEGIN SELECT RAISE(ABORT, 'forced failure'); END",
    );
    try {
      expect((await request('POST', path, 'tok-user1', body, headers)).status).toBe(500);
    } finally {
      opened.sqlite.exec('DROP TRIGGER fail_key');
    }
    const before = await request('GET', path, 'tok-user1');
    expect(
      (before.json as { expenses: Array<{ note: string }> }).expenses.filter(
        (entry) => entry.note === body.note,
      ),
    ).toHaveLength(0);
    expect((await request('POST', path, 'tok-user1', body, headers)).status).toBe(201);
    const after = await request('GET', path, 'tok-user1');
    expect(
      (after.json as { expenses: Array<{ note: string }> }).expenses.filter(
        (entry) => entry.note === body.note,
      ),
    ).toHaveLength(1);
  });

  it('restores a deleted expense and ignores restore on a live one', async () => {
    const created = await request('POST', `/ledgers/${ledgerId}/expenses`, 'tok-user1', {
      paidById: 'user1',
      participantIds: ['user1', 'user2'],
      amountPaise: 20000,
      category: 'groceries',
      note: 'restore me',
      happenedOn: '2026-12-12',
    });
    expect(created.status).toBe(201);
    const expenseId = (created.json as { id: string }).id;

    const listIds = async (): Promise<string[]> => {
      const listed = await request('GET', `/ledgers/${ledgerId}/expenses`, 'tok-user1');
      return (listed.json as { expenses: Array<{ id: string }> }).expenses.map(
        (expense) => expense.id,
      );
    };
    const activityForExpense = async (): Promise<Array<{ action: string }>> => {
      const res = await request('GET', `/ledgers/${ledgerId}/activity`, 'tok-user1');
      return (
        res.json as { activity: Array<{ entityId: string; action: string }> }
      ).activity.filter((entry) => entry.entityId === expenseId);
    };

    const liveRestore = await request(
      'POST',
      `/ledgers/${ledgerId}/expenses/${expenseId}/restore`,
      'tok-user1',
    );
    expect(liveRestore.status).toBe(200);
    expect((await activityForExpense()).filter((entry) => entry.action === 'created')).toHaveLength(
      1,
    );

    expect(
      (await request('DELETE', `/ledgers/${ledgerId}/expenses/${expenseId}`, 'tok-user1')).status,
    ).toBe(200);
    expect(await listIds()).not.toContain(expenseId);

    const restored = await request(
      'POST',
      `/ledgers/${ledgerId}/expenses/${expenseId}/restore`,
      'tok-user1',
    );
    expect(restored.status).toBe(200);
    expect((restored.json as { id: string }).id).toBe(expenseId);
    expect((await listIds()).filter((id) => id === expenseId)).toHaveLength(1);
    expect((await activityForExpense()).map((entry) => entry.action).sort()).toEqual([
      'created',
      'created',
      'deleted',
    ]);

    expect(
      (await request('POST', `/ledgers/${ledgerId}/expenses/${expenseId}/restore`, 'tok-user1'))
        .status,
    ).toBe(200);

    // A subsequent deletion needs its own restore key. Replays within each action are safe.
    for (const key of ['restore-action-one', 'restore-action-two']) {
      const path = `/ledgers/${ledgerId}/expenses/${expenseId}`;
      expect((await request('DELETE', path, 'tok-user1')).status).toBe(200);
      const headers = { 'Idempotency-Key': key };
      for (let attempt = 0; attempt < 2; attempt++) {
        expect(
          (await request('POST', `${path}/restore`, 'tok-user1', undefined, headers)).status,
        ).toBe(200);
        expect(await listIds()).toContain(expenseId);
      }
    }
    expect((await activityForExpense()).filter((entry) => entry.action === 'created')).toHaveLength(
      4,
    );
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

  describe('recurring templates', () => {
    let templateLedgerId = '';

    async function makeTemplateLedger(): Promise<string> {
      const created = await request('POST', '/ledgers', 'tok-user1', { name: 'Template Flat' });
      const id = (created.json as { id: string }).id;
      const invite = await request('POST', `/ledgers/${id}/invites`, 'tok-user1');
      const code = (invite.json as { code: string }).code;
      await request('POST', '/invites/accept', 'tok-user2', { code });
      return id;
    }

    const fixedTemplate = {
      mode: 'fixed',
      dueDay: 5,
      amountPaise: 120000,
      splitMode: 'equal',
      paidById: 'user1',
      category: 'rent',
      note: 'rent',
      participantIds: ['user1', 'user2'],
    };

    it('creates a fixed template with computed equal shares and lists it', async () => {
      templateLedgerId = await makeTemplateLedger();

      const created = await request(
        'POST',
        `/ledgers/${templateLedgerId}/templates`,
        'tok-user1',
        fixedTemplate,
      );
      expect(created.status).toBe(201);
      const templateId = (created.json as { id: string }).id;

      const list = await request('GET', `/ledgers/${templateLedgerId}/templates`, 'tok-user2');
      expect(list.status).toBe(200);
      const items = (
        list.json as {
          templates: Array<{
            id: string;
            mode: string;
            dueDay: number;
            amountPaise: number;
            paused: boolean;
            paidByName: string;
            participantIds: string[];
            participants: Array<{ userId: string; sharePaise: number | null }>;
          }>;
        }
      ).templates;
      expect(items).toHaveLength(1);
      const template = items[0];
      expect(template?.id).toBe(templateId);
      expect(template?.mode).toBe('fixed');
      expect(template?.dueDay).toBe(5);
      expect(template?.amountPaise).toBe(120000);
      expect(template?.paused).toBe(false);
      expect(template?.paidByName).toBe('Atharv');
      expect(template?.participantIds).toEqual(['user1', 'user2']);
      expect(template?.participants.map((participant) => participant.sharePaise)).toEqual([
        60000, 60000,
      ]);
    });

    it('stores null shares on a variable template', async () => {
      const created = await request('POST', `/ledgers/${templateLedgerId}/templates`, 'tok-user1', {
        mode: 'variable',
        dueDay: 7,
        paidById: 'user2',
        category: 'electricity',
        note: 'electricity',
        participantIds: ['user1', 'user2'],
      });
      expect(created.status).toBe(201);

      const list = await request('GET', `/ledgers/${templateLedgerId}/templates`, 'tok-user1');
      const items = (
        list.json as {
          templates: Array<{
            mode: string;
            amountPaise: number | null;
            paidByName: string;
            participants: Array<{ sharePaise: number | null }>;
          }>;
        }
      ).templates;
      const variable = items.find((item) => item.mode === 'variable');
      expect(variable?.amountPaise).toBeNull();
      expect(variable?.paidByName).toBe('Meera');
      expect(variable?.participants.every((p) => p.sharePaise === null)).toBe(true);
    });

    it('rejects malformed template bodies', async () => {
      const cases: Array<Record<string, unknown>> = [
        { ...fixedTemplate, amountPaise: undefined }, // fixed without amount
        { ...fixedTemplate, mode: 'variable' }, // variable with amount
        {
          ...fixedTemplate,
          mode: 'variable',
          amountPaise: undefined,
          splitMode: 'exact',
          participants: [
            { userId: 'user1', sharePaise: 60000 },
            { userId: 'user2', sharePaise: 60000 },
          ],
          participantIds: undefined,
        }, // variable with exact split
        { ...fixedTemplate, participantIds: undefined, participants: undefined }, // neither shape
        {
          ...fixedTemplate,
          participantIds: undefined,
          participants: [
            { userId: 'user1', sharePaise: 60000 },
            { userId: 'user2', sharePaise: 50000 },
          ],
        }, // exact shares that do not sum to the amount
        { ...fixedTemplate, dueDay: 29 }, // due day out of range
        { ...fixedTemplate, participantIds: ['user1', 'user3'] }, // non-member participant
      ];
      for (const body of cases) {
        const res = await request(
          'POST',
          `/ledgers/${templateLedgerId}/templates`,
          'tok-user1',
          body,
        );
        expect(res.status).toBe(400);
      }
    });

    it('edits a template: amount change recomputes equal shares, exact revalidates', async () => {
      const list = await request('GET', `/ledgers/${templateLedgerId}/templates`, 'tok-user1');
      const items = (
        list.json as { templates: Array<{ id: string; mode: string; amountPaise: number }> }
      ).templates;
      const fixed = items.find((item) => item.mode === 'fixed');
      expect(fixed).toBeDefined();
      const templateId = fixed?.id as string;

      // Any active member may edit; a bigger amount recomputes equal shares.
      const edited = await request(
        'PUT',
        `/ledgers/${templateLedgerId}/templates/${templateId}`,
        'tok-user2',
        { ...fixedTemplate, amountPaise: 150000, note: 'rent v2' },
      );
      expect(edited.status).toBe(200);

      const after = await request('GET', `/ledgers/${templateLedgerId}/templates`, 'tok-user1');
      const updated = (
        after.json as {
          templates: Array<{
            id: string;
            amountPaise: number;
            note: string;
            participants: Array<{ sharePaise: number | null }>;
          }>;
        }
      ).templates.find((item) => item.id === templateId);
      expect(updated?.amountPaise).toBe(150000);
      expect(updated?.note).toBe('rent v2');
      expect(updated?.participants.map((participant) => participant.sharePaise)).toEqual([
        75000, 75000,
      ]);

      // Switching to exact stores the entered shares.
      const toExact = await request(
        'PUT',
        `/ledgers/${templateLedgerId}/templates/${templateId}`,
        'tok-user1',
        {
          ...fixedTemplate,
          amountPaise: 150000,
          splitMode: 'exact',
          participantIds: undefined,
          participants: [
            { userId: 'user1', sharePaise: 100000 },
            { userId: 'user2', sharePaise: 50000 },
          ],
        },
      );
      expect(toExact.status).toBe(200);

      const exactList = await request('GET', `/ledgers/${templateLedgerId}/templates`, 'tok-user1');
      const exactTemplate = (
        exactList.json as {
          templates: Array<{
            id: string;
            splitMode: string;
            participants: Array<{ sharePaise: number | null }>;
          }>;
        }
      ).templates.find((item) => item.id === templateId);
      expect(exactTemplate?.splitMode).toBe('exact');
      expect(exactTemplate?.participants.map((participant) => participant.sharePaise)).toEqual([
        100000, 50000,
      ]);
    });

    it('pauses and resumes a template', async () => {
      const list = await request('GET', `/ledgers/${templateLedgerId}/templates`, 'tok-user1');
      const items = (list.json as { templates: Array<{ id: string; mode: string }> }).templates;
      const templateId = items.find((item) => item.mode === 'fixed')?.id as string;

      const paused = await request(
        'POST',
        `/ledgers/${templateLedgerId}/templates/${templateId}/pause`,
        'tok-user2',
      );
      expect(paused.status).toBe(200);
      expect((paused.json as { paused: boolean }).paused).toBe(true);

      const resumed = await request(
        'POST',
        `/ledgers/${templateLedgerId}/templates/${templateId}/resume`,
        'tok-user2',
      );
      expect(resumed.status).toBe(200);
      expect((resumed.json as { paused: boolean }).paused).toBe(false);
    });

    it("creates a fixed template from a new expense and skips this month's auto-log", async () => {
      const ledger = await makeTemplateLedger();
      const created = await request('POST', `/ledgers/${ledger}/expenses`, 'tok-user1', {
        paidById: 'user1',
        participantIds: ['user1', 'user2'],
        amountPaise: 100000,
        category: 'internet',
        note: 'Wifi',
        happenedOn: '2026-12-03',
        recurring: { dueDay: 12 },
      });
      expect(created.status).toBe(201);
      const expenseId = (created.json as { id: string }).id;

      const list = await request('GET', `/ledgers/${ledger}/templates`, 'tok-user1');
      const templatesList = (
        list.json as {
          templates: Array<{
            id: string;
            mode: string;
            dueDay: number;
            amountPaise: number;
            splitMode: string;
            participantIds: string[];
            participants: Array<{ userId: string; sharePaise: number | null }>;
          }>;
        }
      ).templates;
      expect(templatesList).toHaveLength(1);
      const template = templatesList[0];
      expect(template?.mode).toBe('fixed');
      expect(template?.dueDay).toBe(12);
      expect(template?.amountPaise).toBe(100000);
      expect(template?.splitMode).toBe('equal');
      expect(template?.participantIds).toEqual(['user1', 'user2']);
      expect(template?.participants.map((participant) => participant.sharePaise)).toEqual([
        50000, 50000,
      ]);

      const runs = opened.db
        .select()
        .from(templateRunsTable)
        .where(eq(templateRunsTable.templateId, template?.id as string))
        .all();
      expect(runs).toHaveLength(1);
      expect(runs[0]?.dueDate).toBe('2026-12-12');
      expect(runs[0]?.expenseId).toBe(expenseId);

      // The scheduler must not log a second copy on this month's due date.
      expect(runDueTemplates(opened.db, '2026-12-12')).toBe(0);

      const badDueDay = await request('POST', `/ledgers/${ledger}/expenses`, 'tok-user1', {
        paidById: 'user1',
        participantIds: ['user1', 'user2'],
        amountPaise: 100000,
        category: 'internet',
        note: 'Wifi',
        happenedOn: '2026-12-03',
        recurring: { dueDay: 29 },
      });
      expect(badDueDay.status).toBe(400);

      const editWithRecurring = await request(
        'PUT',
        `/ledgers/${ledger}/expenses/${expenseId}`,
        'tok-user1',
        {
          paidById: 'user1',
          participantIds: ['user1', 'user2'],
          amountPaise: 100000,
          category: 'internet',
          note: 'Wifi edited',
          happenedOn: '2026-12-03',
          recurring: { dueDay: 12 },
        },
      );
      expect(editWithRecurring.status).toBe(400);
    });

    it('hides templates from non-members and blocks former members from changes', async () => {
      expect(
        (await request('GET', `/ledgers/${templateLedgerId}/templates`, 'tok-user3')).status,
      ).toBe(404);
      expect(
        (
          await request(
            'POST',
            `/ledgers/${templateLedgerId}/templates`,
            'tok-user3',
            fixedTemplate,
          )
        ).status,
      ).toBe(404);

      opened.db
        .update(membershipsTable)
        .set({ status: 'former', leftAt: new Date() })
        .where(
          and(
            eq(membershipsTable.ledgerId, templateLedgerId),
            eq(membershipsTable.userId, 'user2'),
          ),
        )
        .run();

      const list = await request('GET', `/ledgers/${templateLedgerId}/templates`, 'tok-user2');
      expect(list.status).toBe(200); // former members can still view

      const byFormer = await request(
        'POST',
        `/ledgers/${templateLedgerId}/templates`,
        'tok-user2',
        fixedTemplate,
      );
      expect(byFormer.status).toBe(403);
    });
  });

  describe('deleting a ledger', () => {
    it('lets only the creator hard delete the ledger and every entry in it', async () => {
      const created = await request('POST', '/ledgers', 'tok-user1', { name: 'Delete Me' });
      expect(created.status).toBe(201);
      const id = (created.json as { id: string }).id;
      const invite = await request('POST', `/ledgers/${id}/invites`, 'tok-user1');
      const code = (invite.json as { code: string }).code;
      await request('POST', '/invites/accept', 'tok-user2', { code });
      expect(
        (
          await request('POST', `/ledgers/${id}/expenses`, 'tok-user1', {
            paidById: 'user1',
            participantIds: ['user1', 'user2'],
            amountPaise: 50000,
            category: 'groceries',
            note: 'kitchen',
            happenedOn: '2026-12-20',
          })
        ).status,
      ).toBe(201);
      expect(
        (
          await request('POST', `/ledgers/${id}/settlements`, 'tok-user2', {
            fromUserId: 'user2',
            toUserId: 'user1',
            amountPaise: 25000,
            paidOn: '2026-12-21',
            note: 'half',
          })
        ).status,
      ).toBe(201);
      expect(
        (
          await request('POST', `/ledgers/${id}/templates`, 'tok-user1', {
            mode: 'fixed',
            dueDay: 5,
            amountPaise: 120000,
            splitMode: 'equal',
            paidById: 'user1',
            category: 'rent',
            note: 'rent',
            participantIds: ['user1', 'user2'],
          })
        ).status,
      ).toBe(201);

      const listed = await request('GET', '/ledgers', 'tok-user2');
      const summary = (
        listed.json as { ledgers: Array<{ id: string; createdById: string }> }
      ).ledgers.find((ledger) => ledger.id === id);
      expect(summary?.createdById).toBe('user1');

      expect((await request('DELETE', `/ledgers/${id}`, 'tok-user2')).status).toBe(403);
      expect((await request('DELETE', `/ledgers/${id}`, 'tok-user3')).status).toBe(404);

      const deleted = await request('DELETE', `/ledgers/${id}`, 'tok-user1');
      expect(deleted.status).toBe(200);
      expect(deleted.json).toEqual({ id });
      expect((await request('GET', `/ledgers/${id}`, 'tok-user1')).status).toBe(404);
      expect((await request('GET', `/ledgers/${id}`, 'tok-user2')).status).toBe(404);
      const after = await request('GET', '/ledgers', 'tok-user2');
      expect(
        (after.json as { ledgers: Array<{ id: string }> }).ledgers.some(
          (ledger) => ledger.id === id,
        ),
      ).toBe(false);
    });

    it('rejects empty and overlong ledger names with friendly messages', async () => {
      const empty = await request('POST', '/ledgers', 'tok-user1', { name: '   ' });
      expect(empty.status).toBe(400);
      expect(empty.json).toEqual({ error: 'Give the ledger a name first.' });

      const long = await request('POST', '/ledgers', 'tok-user1', { name: 'a'.repeat(81) });
      expect(long.status).toBe(400);
      expect(long.json).toEqual({ error: 'Keep the ledger name to 80 characters or fewer.' });
    });
  });

  describe('bill-level settlement tracking (D-028)', () => {
    it('caps payments to an expense share and preserves links through delete and restore', async () => {
      const expenseRes = await request('POST', `/ledgers/${ledgerId}/expenses`, 'tok-user1', {
        paidById: 'user1',
        participantIds: ['user1', 'user2'],
        amountPaise: 10000,
        category: 'groceries',
        note: 'tracked bill',
        happenedOn: '2026-12-18',
      });
      expect(expenseRes.status).toBe(201);
      const expenseId = (expenseRes.json as { id: string }).id;

      const wrongPayee = await request('POST', `/ledgers/${ledgerId}/settlements`, 'tok-user2', {
        fromUserId: 'user2',
        toUserId: 'user3',
        amountPaise: 1000,
        paidOn: '2026-12-19',
        note: '',
        expenseId,
      });
      expect(wrongPayee.status).toBe(400);

      const soloExpense = await request('POST', `/ledgers/${ledgerId}/expenses`, 'tok-user1', {
        paidById: 'user1',
        participantIds: ['user1'],
        amountPaise: 5000,
        category: 'other',
        note: 'solo bill',
        happenedOn: '2026-12-18',
      });
      const soloExpenseId = (soloExpense.json as { id: string }).id;
      const nonParticipant = await request(
        'POST',
        `/ledgers/${ledgerId}/settlements`,
        'tok-user2',
        {
          fromUserId: 'user2',
          toUserId: 'user1',
          amountPaise: 1000,
          paidOn: '2026-12-19',
          note: '',
          expenseId: soloExpenseId,
        },
      );
      expect(nonParticipant.status).toBe(400);

      const partial = await request('POST', `/ledgers/${ledgerId}/settlements`, 'tok-user2', {
        fromUserId: 'user2',
        toUserId: 'user1',
        amountPaise: 3000,
        paidOn: '2026-12-19',
        note: 'part one',
        expenseId,
      });
      expect(partial.status).toBe(201);
      const partialId = (partial.json as { id: string }).id;

      const overpay = await request('POST', `/ledgers/${ledgerId}/settlements`, 'tok-user2', {
        fromUserId: 'user2',
        toUserId: 'user1',
        amountPaise: 2500,
        paidOn: '2026-12-20',
        note: 'too much',
        expenseId,
      });
      expect(overpay.status).toBe(400);

      const rest = await request('POST', `/ledgers/${ledgerId}/settlements`, 'tok-user2', {
        fromUserId: 'user2',
        toUserId: 'user1',
        amountPaise: 2000,
        paidOn: '2026-12-20',
        note: 'rest',
        expenseId,
      });
      expect(rest.status).toBe(201);
      const restId = (rest.json as { id: string }).id;

      const afterPaid = await request('POST', `/ledgers/${ledgerId}/settlements`, 'tok-user2', {
        fromUserId: 'user2',
        toUserId: 'user1',
        amountPaise: 1,
        paidOn: '2026-12-21',
        note: 'already paid',
        expenseId,
      });
      expect(afterPaid.status).toBe(400);

      // Editing the settlement without expenseId keeps the link; lowering below paid is rejected.
      const keptLink = await request(
        'PUT',
        `/ledgers/${ledgerId}/settlements/${restId}`,
        'tok-user2',
        {
          fromUserId: 'user2',
          toUserId: 'user1',
          amountPaise: 2000,
          paidOn: '2026-12-20',
          note: 'rest edited',
        },
      );
      expect(keptLink.status).toBe(200);
      const settlementsAfterEdit = await request(
        'GET',
        `/ledgers/${ledgerId}/settlements`,
        'tok-user2',
      );
      const restRow = (
        settlementsAfterEdit.json as {
          settlements: Array<{ id: string; expenseId: string | null }>;
        }
      ).settlements.find((settlement) => settlement.id === restId);
      expect(restRow?.expenseId).toBe(expenseId);

      const shrink = await request(
        'PUT',
        `/ledgers/${ledgerId}/expenses/${expenseId}`,
        'tok-user1',
        {
          paidById: 'user1',
          participants: [
            { userId: 'user1', sharePaise: 7000 },
            { userId: 'user2', sharePaise: 3000 },
          ],
          amountPaise: 10000,
          category: 'groceries',
          note: 'tracked bill',
          happenedOn: '2026-12-18',
        },
      );
      expect(shrink.status).toBe(400);

      const changePayer = await request(
        'PUT',
        `/ledgers/${ledgerId}/expenses/${expenseId}`,
        'tok-user1',
        {
          paidById: 'user2',
          participants: [
            { userId: 'user1', sharePaise: 5000 },
            { userId: 'user2', sharePaise: 5000 },
          ],
          amountPaise: 10000,
          category: 'groceries',
          note: 'tracked bill',
          happenedOn: '2026-12-18',
        },
      );
      expect(changePayer.status).toBe(400);

      const noteEdit = await request(
        'PUT',
        `/ledgers/${ledgerId}/expenses/${expenseId}`,
        'tok-user1',
        {
          paidById: 'user1',
          participants: [
            { userId: 'user1', sharePaise: 5000 },
            { userId: 'user2', sharePaise: 5000 },
          ],
          amountPaise: 10000,
          category: 'groceries',
          note: 'tracked bill edited',
          happenedOn: '2026-12-18',
        },
      );
      expect(noteEdit.status).toBe(200);

      // Editing the partial payment upward past the unpaid share is capped.
      const raisePartial = await request(
        'PUT',
        `/ledgers/${ledgerId}/settlements/${partialId}`,
        'tok-user2',
        {
          fromUserId: 'user2',
          toUserId: 'user1',
          amountPaise: 5000,
          paidOn: '2026-12-19',
          note: 'part one',
        },
      );
      expect(raisePartial.status).toBe(400);

      expect(
        (await request('DELETE', `/ledgers/${ledgerId}/expenses/${expenseId}`, 'tok-user1')).status,
      ).toBe(200);
      const settlementsAfterDelete = await request(
        'GET',
        `/ledgers/${ledgerId}/settlements`,
        'tok-user2',
      );
      const linkedAfterDelete = (
        settlementsAfterDelete.json as {
          settlements: Array<{ id: string; expenseId: string | null }>;
        }
      ).settlements.filter((settlement) => settlement.id === partialId || settlement.id === restId);
      expect(linkedAfterDelete).toHaveLength(2);
      expect(linkedAfterDelete.every((settlement) => settlement.expenseId === expenseId)).toBe(
        true,
      );
      expect(
        (await request('POST', `/ledgers/${ledgerId}/expenses/${expenseId}/restore`, 'tok-user1'))
          .status,
      ).toBe(200);
      const repayAfterRestore = await request(
        'POST',
        `/ledgers/${ledgerId}/settlements`,
        'tok-user2',
        {
          fromUserId: 'user2',
          toUserId: 'user1',
          amountPaise: 1,
          paidOn: '2026-12-21',
          note: '',
          expenseId,
        },
      );
      expect(repayAfterRestore.status).toBe(400);
    });
  });

  describe('push token registration', () => {
    const token = 'ExpoPushToken[api-test-device]';
    const rowsForToken = () =>
      opened.db.select().from(pushTokensTable).where(eq(pushTokensTable.token, token)).all();

    it('rejects a missing bearer token and a malformed push token', async () => {
      expect((await request('POST', '/push-tokens', null, { token })).status).toBe(401);
      expect((await request('POST', '/push-tokens', 'tok-user1', { token: 'nope' })).status).toBe(
        400,
      );
    });

    it('moves the device row to whoever signed in last', async () => {
      expect((await request('POST', '/push-tokens', 'tok-user1', { token })).status).toBe(200);
      expect(rowsForToken()[0]?.userId).toBe('user1');

      // A second account on the same phone takes the row over, so pushes
      // follow the current sign-in and never double up.
      expect((await request('POST', '/push-tokens', 'tok-user2', { token })).status).toBe(200);
      expect(rowsForToken()).toHaveLength(1);
      expect(rowsForToken()[0]?.userId).toBe('user2');
    });

    it('sign-out deletes only the row the caller owns', async () => {
      // user1 no longer owns the row, so their delete must leave it alone.
      expect((await request('DELETE', '/push-tokens', 'tok-user1', { token })).status).toBe(200);
      expect(rowsForToken()).toHaveLength(1);

      expect((await request('DELETE', '/push-tokens', 'tok-user2', { token })).status).toBe(200);
      expect(rowsForToken()).toHaveLength(0);
    });

    it('pushes a new expense to the other people on it, never the actor', async () => {
      const token1 = 'ExpoPushToken[push-user1]';
      const token2 = 'ExpoPushToken[push-user2]';
      const sent: Array<{
        to: string;
        title: string;
        body: string;
        data: Record<string, unknown>;
      }> = [];
      const realFetch = globalThis.fetch.bind(globalThis);
      const fetchMock = vi.fn(
        async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
          if (String(input).includes('exp.host')) {
            const messages = JSON.parse(String(init?.body)) as typeof sent;
            sent.push(...messages);
            return {
              ok: true,
              status: 200,
              json: async () => ({ data: messages.map(() => ({ status: 'ok' })) }),
            } as Response;
          }
          return realFetch(input, init);
        },
      );
      vi.stubGlobal('fetch', fetchMock);
      try {
        expect((await request('POST', '/push-tokens', 'tok-user1', { token: token1 })).status).toBe(
          200,
        );
        expect((await request('POST', '/push-tokens', 'tok-user2', { token: token2 })).status).toBe(
          200,
        );

        const created = await request('POST', `/ledgers/${ledgerId}/expenses`, 'tok-user2', {
          paidById: 'user2',
          participantIds: ['user1', 'user2'],
          amountPaise: 100000,
          category: 'groceries',
          note: 'push check',
          happenedOn: '2026-12-12',
        });
        expect(created.status).toBe(201);

        await vi.waitFor(() => expect(sent.length).toBeGreaterThan(0));
        expect(sent).toHaveLength(1);
        expect(sent[0]?.to).toBe(token1);
        expect(sent[0]?.title).toBe('Meera added Groceries');
        expect(sent[0]?.body).toBe('₹1,000 in Flat 402 · push check');
        expect(sent[0]?.data).toMatchObject({
          kind: 'expense_created',
          ledgerId,
          expenseId: (created.json as { id: string }).id,
        });
      } finally {
        vi.unstubAllGlobals();
        await request('DELETE', '/push-tokens', 'tok-user1', { token: token1 });
        await request('DELETE', '/push-tokens', 'tok-user2', { token: token2 });
      }
    });
  });
});
