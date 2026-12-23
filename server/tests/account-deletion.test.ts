import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fileURLToPath } from 'node:url';

import { createApp } from '../src/app.js';
import { openDatabase } from '../src/db/client.js';
import {
  accountDeletions,
  activityLog,
  expenseParticipants,
  expenses,
  ledgers,
  memberships,
  pushTokens,
  settlements,
  users,
} from '../src/db/schema.js';
import { processAccountDeletions } from '../src/services/account-deletion.js';

describe('account deletion', () => {
  let database: ReturnType<typeof openDatabase>;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    database = openDatabase(':memory:');
    migrate(database.db, {
      migrationsFolder: fileURLToPath(new URL('../src/db/migrations', import.meta.url)),
    });
    const { db } = database;
    app = createApp({
      db,
      verifyToken: async (token) => ({
        userId: token === 'stale' ? 'owner' : token,
        recentlyVerified: token !== 'stale',
      }),
      fetchClerkUser: async () => ({ name: 'Owner', email: 'owner@example.invalid' }),
    });
    db.insert(users)
      .values([
        { id: 'owner', name: 'Owner', email: 'owner@example.invalid', upiId: 'owner@bank' },
        { id: 'successor', name: 'Meera', email: 'meera@example.invalid' },
        { id: 'former', name: 'Kabir', email: 'kabir@example.invalid' },
      ])
      .run();
    db.insert(ledgers)
      .values([
        { id: 'shared', name: 'Flat 402', createdById: 'owner' },
        { id: 'private', name: 'Personal', createdById: 'owner' },
      ])
      .run();
    db.insert(memberships)
      .values([
        { ledgerId: 'shared', userId: 'owner' },
        { ledgerId: 'shared', userId: 'successor' },
        { ledgerId: 'shared', userId: 'former', status: 'former' },
        { ledgerId: 'private', userId: 'owner' },
      ])
      .run();
    db.insert(expenses)
      .values({
        id: 'bill',
        ledgerId: 'shared',
        paidById: 'owner',
        createdById: 'owner',
        amountPaise: 20000,
        category: 'groceries',
        happenedOn: '2026-12-23',
        note: 'Private note',
      })
      .run();
    db.insert(expenseParticipants)
      .values([
        { expenseId: 'bill', userId: 'owner', position: 0, sharePaise: 10000 },
        { expenseId: 'bill', userId: 'successor', position: 1, sharePaise: 10000 },
      ])
      .run();
    db.insert(settlements)
      .values({
        id: 'payment',
        ledgerId: 'shared',
        fromUserId: 'successor',
        toUserId: 'owner',
        recordedById: 'owner',
        expenseId: 'bill',
        paidOn: '2026-12-23',
        amountPaise: 2500,
        utr: 'private-ref',
      })
      .run();
    db.insert(activityLog)
      .values({
        id: 'event',
        entityId: 'bill',
        ledgerId: 'shared',
        actorId: 'owner',
        entityType: 'expense',
        action: 'created',
        snapshotJson: JSON.stringify({
          paidById: 'owner',
          paidByName: 'Owner',
          note: 'Private note',
        }),
      })
      .run();
    db.insert(pushTokens).values({ token: 'device-token', userId: 'owner' }).run();
  });

  afterEach(() => database.sqlite.close());

  it('requires fresh verification and an active replacement for every shared ledger', async () => {
    const submit = (token: string, transfers: { ledgerId: string; successorId: string }[]) =>
      request(app)
        .post('/account-deletion')
        .set('Authorization', 'Bearer ' + token)
        .send({ transfers });
    await submit('stale', [{ ledgerId: 'shared', successorId: 'successor' }]).expect(403);
    await submit('owner', []).expect(409);
    await submit('owner', [{ ledgerId: 'shared', successorId: 'former' }]).expect(409);
    expect(database.db.select().from(accountDeletions).all()).toEqual([]);
    expect(database.db.select().from(ledgers).all()).toHaveLength(2);
    await request(app)
      .get('/account-deletion')
      .set('Authorization', 'Bearer owner')
      .expect(200)
      .expect(({ body }) => {
        expect(body.openBalances).toEqual([{ id: 'shared', name: 'Flat 402', netPaise: 7500 }]);
        expect(body.ledgers).toContainEqual({
          id: 'shared',
          name: 'Flat 402',
          hasOtherMembers: true,
          successors: [{ id: 'successor', name: 'Meera' }],
        });
      });
  });

  it('transfers ownership, preserves balances and linked payments, and retries Clerk deletion', async () => {
    const balances = () =>
      request(app)
        .get('/ledgers/shared/balances')
        .set('Authorization', 'Bearer successor')
        .expect(200);
    const before = await balances();
    const submit = () =>
      request(app)
        .post('/account-deletion')
        .set('Authorization', 'Bearer owner')
        .send({ transfers: [{ ledgerId: 'shared', successorId: 'successor' }] })
        .expect(202);
    await submit();
    await submit();

    const { db, sqlite } = database;
    expect(db.select().from(ledgers).all()).toEqual([
      expect.objectContaining({ id: 'shared', createdById: 'successor' }),
    ]);
    expect(
      db
        .select()
        .from(users)
        .all()
        .some((user) => user.id === 'owner'),
    ).toBe(false);
    expect(db.select().from(pushTokens).all()).toEqual([]);
    expect(db.select().from(expenses).get()).toMatchObject({ id: 'bill', note: '' });
    expect(db.select().from(settlements).get()).toMatchObject({
      expenseId: 'bill',
      amountPaise: 2500,
      utr: null,
    });
    expect(db.select().from(activityLog).get()?.snapshotJson).toContain('Deleted member');
    expect(db.select().from(activityLog).get()?.snapshotJson).not.toContain('Private note');
    expect(sqlite.pragma('foreign_key_check')).toEqual([]);
    const after = await balances();
    expect(before.body.positions).toContainEqual(
      expect.objectContaining({ userId: 'successor', netPaise: -7500 }),
    );
    expect(after.body.positions).toContainEqual(
      expect.objectContaining({ userId: 'successor', netPaise: -7500 }),
    );
    await request(app).post('/auth/sync').set('Authorization', 'Bearer owner').expect(401);
    const deletedMember = db.select().from(expenses).get()?.paidById;
    expect(deletedMember).toBeTruthy();
    await request(app)
      .post('/ledgers/shared/settlements')
      .set('Authorization', 'Bearer successor')
      .send({
        fromUserId: 'successor',
        toUserId: deletedMember,
        amountPaise: 7500,
        paidOn: '2026-12-23',
      })
      .expect(409);

    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const remove = vi
      .fn<(userId: string) => Promise<void>>()
      .mockRejectedValueOnce(new Error('Clerk offline'))
      .mockResolvedValueOnce(undefined);
    try {
      await processAccountDeletions(db, remove);
      expect(db.select().from(accountDeletions).get()?.clerkUserId).toBe('owner');
      await processAccountDeletions(db, remove);
      expect(db.select().from(accountDeletions).get()?.clerkUserId).toBeNull();
      expect(remove).toHaveBeenCalledTimes(2);
      await request(app).get('/ledgers').set('Authorization', 'Bearer owner').expect(401);
    } finally {
      log.mockRestore();
    }
  });
});
