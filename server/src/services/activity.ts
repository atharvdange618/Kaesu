import { eq } from 'drizzle-orm';

import type { Db } from '../db/client.js';
import { activityLog, users } from '../db/schema.js';
import { newId } from '../lib/ids.js';

export interface ExpenseSnapshotParticipant {
  userId: string;
  sharePaise: number;
}

export interface ExpenseSnapshot {
  id: string;
  ledgerId: string;
  paidById: string;
  paidByName: string;
  amountPaise: number;
  category: string;
  note: string;
  happenedOn: string;
  participants: ExpenseSnapshotParticipant[];
}

export interface SettlementSnapshot {
  id: string;
  ledgerId: string;
  fromUserId: string;
  toUserId: string;
  amountPaise: number;
  paidOn: string;
  note: string;
  utr: string | null;
  expenseId: string | null;
}

export interface FieldChange {
  from: unknown;
  to: unknown;
}

export type ActivityChanges = Record<string, FieldChange>;

export function getUserName(db: Db, userId: string): string {
  const [row] = db.select({ name: users.name }).from(users).where(eq(users.id, userId)).all();
  return row?.name ?? userId;
}

export function buildExpenseSnapshot(input: {
  id: string;
  ledgerId: string;
  paidById: string;
  paidByName: string;
  amountPaise: number;
  category: string;
  note: string;
  happenedOn: string;
  participants: readonly ExpenseSnapshotParticipant[];
}): ExpenseSnapshot {
  return { ...input, participants: input.participants.map((participant) => ({ ...participant })) };
}

/**
 * Old-to-new per field between the stored expense and the edited values.
 * Returns null when nothing changed, so no-op edits write no activity row.
 * Participant order matters: it decides leftover paise on equal splits.
 */
export function diffExpense(
  before: ExpenseSnapshot,
  after: {
    paidById: string;
    amountPaise: number;
    category: string;
    note: string;
    happenedOn: string;
    participants: readonly ExpenseSnapshotParticipant[];
  },
): ActivityChanges | null {
  const changes: ActivityChanges = {};
  const scalar = (field: string, from: unknown, to: unknown): void => {
    if (from !== to) {
      changes[field] = { from, to };
    }
  };
  scalar('paidById', before.paidById, after.paidById);
  scalar('amountPaise', before.amountPaise, after.amountPaise);
  scalar('category', before.category, after.category);
  scalar('note', before.note, after.note);
  scalar('happenedOn', before.happenedOn, after.happenedOn);

  const beforeIds = before.participants.map((participant) => participant.userId);
  const afterIds = after.participants.map((participant) => participant.userId);
  if (beforeIds.join('\n') !== afterIds.join('\n')) {
    changes.participants = { from: beforeIds, to: afterIds };
  }

  const beforeShares: Record<string, number> = {};
  for (const participant of before.participants) {
    beforeShares[participant.userId] = participant.sharePaise;
  }
  const afterShares: Record<string, number> = {};
  for (const participant of after.participants) {
    afterShares[participant.userId] = participant.sharePaise;
  }
  const sharesDiffer =
    Object.keys(beforeShares).length !== Object.keys(afterShares).length ||
    Object.entries(afterShares).some(([userId, share]) => beforeShares[userId] !== share);
  if (sharesDiffer) {
    changes.shares = { from: beforeShares, to: afterShares };
  }

  return Object.keys(changes).length > 0 ? changes : null;
}

/**
 * Old-to-new per field between the stored settlement and the edited values.
 * Returns null when nothing changed, so no-op edits write no activity row.
 */
export function diffSettlement(
  before: SettlementSnapshot,
  after: {
    fromUserId: string;
    toUserId: string;
    amountPaise: number;
    paidOn: string;
    note: string;
    utr: string | null;
    expenseId: string | null;
  },
): ActivityChanges | null {
  const changes: ActivityChanges = {};
  const scalar = (field: string, from: unknown, to: unknown): void => {
    if (from !== to) {
      changes[field] = { from, to };
    }
  };
  scalar('fromUserId', before.fromUserId, after.fromUserId);
  scalar('toUserId', before.toUserId, after.toUserId);
  scalar('amountPaise', before.amountPaise, after.amountPaise);
  scalar('paidOn', before.paidOn, after.paidOn);
  scalar('note', before.note, after.note);
  scalar('utr', before.utr, after.utr);
  scalar('expenseId', before.expenseId, after.expenseId);
  return Object.keys(changes).length > 0 ? changes : null;
}

export interface ActivityInsert {
  ledgerId: string;
  actorId: string;
  entityType: 'expense' | 'settlement';
  entityId: string;
  action: 'created' | 'updated' | 'deleted';
  snapshot: ExpenseSnapshot | SettlementSnapshot;
  changes: ActivityChanges | null;
}

export function activityRowValues(input: ActivityInsert): typeof activityLog.$inferInsert {
  return {
    id: newId(),
    ledgerId: input.ledgerId,
    actorId: input.actorId,
    entityType: input.entityType,
    entityId: input.entityId,
    action: input.action,
    snapshotJson: JSON.stringify(input.snapshot),
    changesJson: input.changes ? JSON.stringify(input.changes) : null,
  };
}

export function parseActivityJson<T>(value: string | null): T | null {
  if (value === null) {
    return null;
  }
  const parsed: unknown = JSON.parse(value);
  return parsed as T;
}
