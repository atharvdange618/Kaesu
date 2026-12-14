import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import { openDatabase, type OpenedDatabase } from '../src/db/client.js';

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
});
