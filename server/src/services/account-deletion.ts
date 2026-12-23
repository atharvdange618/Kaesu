import { createHash } from 'node:crypto';
import { deletedMemberPrefix, isDeletedMember } from '../../../shared/ledger.js';

import { and, eq, gt, isNull, lt, or, sql } from 'drizzle-orm';

import type { Db } from '../db/client.js';
import { accountDeletions, activityLog, ledgers, memberships, users } from '../db/schema.js';
import { ApiError } from '../lib/errors.js';
import { newId } from '../lib/ids.js';

const deletedMemberName = 'Deleted member';
const tokenBlockMs = 24 * 60 * 60 * 1000;

export interface OwnershipTransfer {
  ledgerId: string;
  successorId: string;
}

function subjectHash(userId: string): string {
  return createHash('sha256').update(userId).digest('hex');
}

export function accountAccessBlocked(db: Db, userId: string): boolean {
  return Boolean(
    db
      .select({ subject: accountDeletions.tokenSubjectHash })
      .from(accountDeletions)
      .where(
        and(
          eq(accountDeletions.tokenSubjectHash, subjectHash(userId)),
          or(
            gt(accountDeletions.blockedUntil, new Date()),
            eq(accountDeletions.clerkUserId, userId),
          ),
        ),
      )
      .get(),
  );
}

export function previewAccountDeletion(db: Db, userId: string) {
  return db
    .select({ id: ledgers.id, name: ledgers.name })
    .from(ledgers)
    .where(eq(ledgers.createdById, userId))
    .all()
    .map((ledger) => {
      const otherMembers = db
        .select({ id: users.id, name: users.name, status: memberships.status })
        .from(memberships)
        .innerJoin(users, eq(users.id, memberships.userId))
        .where(eq(memberships.ledgerId, ledger.id))
        .all()
        .filter((member) => member.id !== userId && !isDeletedMember(member.id));

      return {
        ...ledger,
        hasOtherMembers: otherMembers.length > 0,
        successors: otherMembers
          .filter((member) => member.status === 'active')
          .map(({ id, name }) => ({ id, name })),
      };
    });
}

function rewriteHistory(
  value: unknown,
  userId: string,
  replacement: string,
  redactText: boolean,
): unknown {
  if (typeof value === 'string') {
    return value === userId ? replacement : value;
  }
  if (Array.isArray(value)) {
    return value.map((entry: unknown) => rewriteHistory(entry, userId, replacement, redactText));
  }
  if (value && typeof value === 'object') {
    const record = Object.fromEntries(
      Object.entries(value).map(([key, entry]: [string, unknown]) => [
        key === userId ? replacement : key,
        rewriteHistory(entry, userId, replacement, redactText),
      ]),
    );
    if (record.paidById === replacement) record.paidByName = deletedMemberName;
    if (redactText && 'note' in record)
      record.note = typeof record.note === 'string' ? '' : { from: '', to: '' };
    if (
      (redactText || record.fromUserId === replacement || record.toUserId === replacement) &&
      'utr' in record
    ) {
      record.utr = record.utr && typeof record.utr === 'object' ? { from: null, to: null } : null;
    }
    return record;
  }
  return value;
}

export function requestAccountDeletion(
  db: Db,
  userId: string,
  transfers: OwnershipTransfer[],
): void {
  db.transaction(() => {
    if (accountAccessBlocked(db, userId)) return;

    const preview = previewAccountDeletion(db, userId);
    const choices = new Map(transfers.map(({ ledgerId, successorId }) => [ledgerId, successorId]));
    const sharedOwned = preview.filter((ledger) => ledger.hasOtherMembers);
    if (
      choices.size !== transfers.length ||
      choices.size !== sharedOwned.length ||
      sharedOwned.some(
        (ledger) => !ledger.successors.some(({ id }) => id === choices.get(ledger.id)),
      )
    ) {
      throw ApiError.conflict('Choose an active member for every shared ledger you own.');
    }

    const now = new Date();
    db.insert(accountDeletions)
      .values({
        tokenSubjectHash: subjectHash(userId),
        clerkUserId: userId,
        blockedUntil: new Date(now.getTime() + tokenBlockMs),
      })
      .onConflictDoUpdate({
        target: accountDeletions.tokenSubjectHash,
        set: { clerkUserId: userId, blockedUntil: new Date(now.getTime() + tokenBlockMs) },
      })
      .run();

    for (const ledger of preview) {
      const successor = choices.get(ledger.id);
      if (successor) {
        db.update(ledgers)
          .set({ createdById: successor, updatedAt: now })
          .where(eq(ledgers.id, ledger.id))
          .run();
      } else {
        db.delete(ledgers).where(eq(ledgers.id, ledger.id)).run();
      }
    }

    const memberLedgers = db
      .select({ id: memberships.ledgerId })
      .from(memberships)
      .where(eq(memberships.userId, userId))
      .all();
    db.run(sql`DELETE FROM invites WHERE created_by_id = ${userId}`);
    db.run(sql`DELETE FROM templates WHERE created_by_id = ${userId} OR paid_by_id = ${userId}
      OR id IN (SELECT template_id FROM template_participants WHERE user_id = ${userId})`);

    for (const { id: ledgerId } of memberLedgers) {
      const replacement = deletedMemberPrefix + newId();
      const history = db.select().from(activityLog).where(eq(activityLog.ledgerId, ledgerId)).all();
      const authored = new Set(
        history
          .filter((row) => row.actorId === userId && row.action === 'created')
          .map((row) => `${row.entityType}:${row.entityId}`),
      );
      db.insert(users)
        .values({
          id: replacement,
          name: deletedMemberName,
          email: replacement + '@example.invalid',
        })
        .run();
      db.run(sql`UPDATE memberships SET user_id = ${replacement}, status = 'former', left_at = ${now.getTime()}
        WHERE ledger_id = ${ledgerId} AND user_id = ${userId}`);
      db.run(
        sql`UPDATE expenses SET note = '' WHERE ledger_id = ${ledgerId} AND created_by_id = ${userId}`,
      );
      db.run(
        sql`UPDATE settlements SET note = '', utr = NULL WHERE ledger_id = ${ledgerId} AND recorded_by_id = ${userId}`,
      );
      db.run(sql`UPDATE settlements SET utr = NULL WHERE ledger_id = ${ledgerId}
        AND (from_user_id = ${userId} OR to_user_id = ${userId})`);
      db.run(
        sql`UPDATE expenses SET paid_by_id = ${replacement} WHERE ledger_id = ${ledgerId} AND paid_by_id = ${userId}`,
      );
      db.run(
        sql`UPDATE expenses SET created_by_id = ${replacement} WHERE ledger_id = ${ledgerId} AND created_by_id = ${userId}`,
      );
      db.run(sql`UPDATE expense_participants SET user_id = ${replacement} WHERE user_id = ${userId}
        AND expense_id IN (SELECT id FROM expenses WHERE ledger_id = ${ledgerId})`);
      db.run(
        sql`UPDATE settlements SET from_user_id = ${replacement} WHERE ledger_id = ${ledgerId} AND from_user_id = ${userId}`,
      );
      db.run(
        sql`UPDATE settlements SET to_user_id = ${replacement} WHERE ledger_id = ${ledgerId} AND to_user_id = ${userId}`,
      );
      db.run(
        sql`UPDATE settlements SET recorded_by_id = ${replacement} WHERE ledger_id = ${ledgerId} AND recorded_by_id = ${userId}`,
      );

      for (const row of history) {
        const actorDeleted = row.actorId === userId;
        const redactText = actorDeleted || authored.has(`${row.entityType}:${row.entityId}`);
        const rewrite = (raw: string | null) =>
          raw
            ? JSON.stringify(
                rewriteHistory(JSON.parse(raw) as unknown, userId, replacement, redactText),
              )
            : null;
        const snapshotJson = rewrite(row.snapshotJson);
        const changesJson = rewrite(row.changesJson);
        if (actorDeleted || snapshotJson !== row.snapshotJson || changesJson !== row.changesJson) {
          db.update(activityLog)
            .set({
              actorId: actorDeleted ? replacement : row.actorId,
              snapshotJson,
              changesJson,
            })
            .where(eq(activityLog.id, row.id))
            .run();
        }
      }
    }
    db.delete(users).where(eq(users.id, userId)).run();
  });
}

export async function processAccountDeletions(
  db: Db,
  deleteClerkUser: (userId: string) => Promise<void>,
): Promise<void> {
  for (const job of db.select().from(accountDeletions).all()) {
    if (!job.clerkUserId) continue;
    try {
      await deleteClerkUser(job.clerkUserId);
      db.update(accountDeletions)
        .set({ clerkUserId: null, blockedUntil: new Date(Date.now() + tokenBlockMs) })
        .where(eq(accountDeletions.tokenSubjectHash, job.tokenSubjectHash))
        .run();
    } catch {
      console.error('Clerk account deletion failed. The worker will retry.');
    }
  }
  db.delete(accountDeletions)
    .where(and(isNull(accountDeletions.clerkUserId), lt(accountDeletions.blockedUntil, new Date())))
    .run();
}

export function startAccountDeletionWorker(
  db: Db,
  deleteClerkUser: (userId: string) => Promise<void>,
): void {
  let running = false;
  const tick = () => {
    if (running) return;
    running = true;
    void processAccountDeletions(db, deleteClerkUser)
      .catch(() => console.error('Account deletion worker failed.'))
      .finally(() => {
        running = false;
      });
  };
  tick();
  setInterval(tick, 30_000).unref();
}
