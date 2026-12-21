import { eq, inArray } from 'drizzle-orm';

import type { Db } from '../db/client.js';
import { ledgers, pushTokens } from '../db/schema.js';
import { labelOfCategory } from '../lib/categories.js';
import { getUserName, type ExpenseSnapshot, type SettlementSnapshot } from './activity.js';
import { sendPush } from './push.js';

const rupeeFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

const paiseFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Integer paise to "₹1,200" or "₹12.50" (D-019, D-025). */
export function formatPaise(amountPaise: number): string {
  const rupees = Math.abs(amountPaise) / 100;
  return amountPaise % 100 === 0 ? rupeeFormatter.format(rupees) : paiseFormatter.format(rupees);
}

export function getLedgerName(db: Db, ledgerId: string): string {
  const [row] = db
    .select({ name: ledgers.name })
    .from(ledgers)
    .where(eq(ledgers.id, ledgerId))
    .limit(1)
    .all();
  return row?.name ?? 'your ledger';
}

function withNote(text: string, note: string): string {
  const trimmed = note.trim();
  return trimmed.length > 0 ? `${text} · ${trimmed}` : text;
}

function expenseBody(
  db: Db,
  snapshot: ExpenseSnapshot,
  { autoLogged = false, amountPrefix }: { autoLogged?: boolean; amountPrefix?: string } = {},
): string {
  const ledgerName = getLedgerName(db, snapshot.ledgerId);
  const amount = amountPrefix ?? formatPaise(snapshot.amountPaise);
  const base = `${amount} in ${ledgerName}${autoLogged ? ' · auto-logged' : ''}`;
  return withNote(base, snapshot.note);
}

/**
 * Payer plus every participant named in the snapshots, minus the actor who
 * made the change. For an edit, pass the before and after snapshots so a
 * removed person still hears and a newly added person hears too.
 */
export function expenseRecipientIds(
  snapshots: readonly ExpenseSnapshot[],
  actorId: string,
): string[] {
  const ids = new Set<string>();
  for (const snapshot of snapshots) {
    ids.add(snapshot.paidById);
    for (const participant of snapshot.participants) {
      ids.add(participant.userId);
    }
  }
  ids.delete(actorId);
  return [...ids];
}

/** Both sides of the settlement, minus the actor who recorded it. */
export function settlementRecipientIds(snapshot: SettlementSnapshot, actorId: string): string[] {
  const ids = new Set([snapshot.fromUserId, snapshot.toUserId]);
  ids.delete(actorId);
  return [...ids];
}

async function sendToUsers(
  db: Db,
  userIds: readonly string[],
  message: { title: string; body: string; data: Record<string, unknown> },
): Promise<number> {
  if (userIds.length === 0) {
    return 0;
  }
  const tokens = db
    .select({ token: pushTokens.token })
    .from(pushTokens)
    .where(inArray(pushTokens.userId, [...userIds]))
    .all();
  if (tokens.length === 0) {
    return 0;
  }
  return sendPush(
    db,
    tokens.map(({ token }) => ({
      to: token,
      title: message.title,
      body: message.body,
      sound: 'default' as const,
      channelId: 'default',
      data: message.data,
    })),
  );
}

export async function notifyExpenseCreated(
  db: Db,
  input: { actorId: string; snapshot: ExpenseSnapshot; autoLogged?: boolean },
): Promise<number> {
  const category = labelOfCategory(input.snapshot.category);
  const title = input.autoLogged
    ? `${category} bill logged`
    : `${getUserName(db, input.actorId)} added ${category}`;
  return sendToUsers(db, expenseRecipientIds([input.snapshot], input.actorId), {
    title,
    body: expenseBody(db, input.snapshot, { autoLogged: input.autoLogged }),
    data: {
      kind: 'expense_created',
      ledgerId: input.snapshot.ledgerId,
      expenseId: input.snapshot.id,
    },
  });
}

export async function notifyExpenseUpdated(
  db: Db,
  input: { actorId: string; before: ExpenseSnapshot; after: ExpenseSnapshot },
): Promise<number> {
  const amountChanged = input.before.amountPaise !== input.after.amountPaise;
  const amountPrefix = amountChanged
    ? `${formatPaise(input.before.amountPaise)} → ${formatPaise(input.after.amountPaise)}`
    : undefined;
  return sendToUsers(db, expenseRecipientIds([input.before, input.after], input.actorId), {
    title: `${getUserName(db, input.actorId)} updated ${labelOfCategory(input.after.category)}`,
    body: expenseBody(db, input.after, { amountPrefix }),
    data: {
      kind: 'expense_updated',
      ledgerId: input.after.ledgerId,
      expenseId: input.after.id,
    },
  });
}

export async function notifyExpenseDeleted(
  db: Db,
  input: { actorId: string; snapshot: ExpenseSnapshot },
): Promise<number> {
  return sendToUsers(db, expenseRecipientIds([input.snapshot], input.actorId), {
    title: `${getUserName(db, input.actorId)} deleted ${labelOfCategory(input.snapshot.category)}`,
    body: expenseBody(db, input.snapshot),
    data: {
      kind: 'expense_deleted',
      ledgerId: input.snapshot.ledgerId,
      expenseId: input.snapshot.id,
    },
  });
}

export async function notifySettlementCreated(
  db: Db,
  input: { actorId: string; snapshot: SettlementSnapshot },
): Promise<number> {
  const ledgerName = getLedgerName(db, input.snapshot.ledgerId);
  const fromName = getUserName(db, input.snapshot.fromUserId);
  const toName = getUserName(db, input.snapshot.toUserId);
  const base = `${formatPaise(input.snapshot.amountPaise)} in ${ledgerName}`;
  return sendToUsers(db, settlementRecipientIds(input.snapshot, input.actorId), {
    title: `${fromName} paid ${toName}`,
    body: withNote(base, input.snapshot.note),
    data: {
      kind: 'settlement_created',
      ledgerId: input.snapshot.ledgerId,
      settlementId: input.snapshot.id,
    },
  });
}

export async function notifySettlementUpdated(
  db: Db,
  input: { actorId: string; before: SettlementSnapshot; after: SettlementSnapshot },
): Promise<number> {
  const amountChanged = input.before.amountPaise !== input.after.amountPaise;
  const amountText = amountChanged
    ? `${formatPaise(input.before.amountPaise)} → ${formatPaise(input.after.amountPaise)}`
    : formatPaise(input.after.amountPaise);
  const base = `${amountText} in ${getLedgerName(db, input.after.ledgerId)}`;
  const recipients = new Set([
    ...settlementRecipientIds(input.before, input.actorId),
    ...settlementRecipientIds(input.after, input.actorId),
  ]);
  return sendToUsers(db, [...recipients], {
    title: `${getUserName(db, input.actorId)} updated a settlement`,
    body: withNote(base, input.after.note),
    data: {
      kind: 'settlement_updated',
      ledgerId: input.after.ledgerId,
      settlementId: input.after.id,
    },
  });
}

export async function notifySettlementDeleted(
  db: Db,
  input: { actorId: string; snapshot: SettlementSnapshot },
): Promise<number> {
  const base = `${formatPaise(input.snapshot.amountPaise)} in ${getLedgerName(db, input.snapshot.ledgerId)}`;
  return sendToUsers(db, settlementRecipientIds(input.snapshot, input.actorId), {
    title: `${getUserName(db, input.actorId)} deleted a settlement`,
    body: withNote(base, input.snapshot.note),
    data: {
      kind: 'settlement_deleted',
      ledgerId: input.snapshot.ledgerId,
      settlementId: input.snapshot.id,
    },
  });
}

/**
 * Fire-and-forget wrapper for route handlers. A push failure is logged and
 * never fails the action that already succeeded on the server.
 */
export function dispatchNotification(task: Promise<number>): void {
  void task.catch((error: unknown) => {
    console.error('[push] notification failed', error);
  });
}
