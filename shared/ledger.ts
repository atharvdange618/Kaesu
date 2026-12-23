/**
 * Pure ledger math for Kaesu, ported from Tabi's budget service.
 *
 * Every amount is an integer count of paise (decisions D-003 and D-019).
 * A positive net position means the ledger owes that person money. Transfers
 * simplify those positions greedily into at most n - 1 payments.
 */

export interface LedgerExpense {
  paidById: string;
  /** Snapshot of who shares the cost, in entry order. The payer may or may not be included. */
  participantIds: readonly string[];
  amountPaise: number;
  /**
   * Stored per-person shares in paise, keyed by participant. They must cover
   * exactly the participants and add up to amountPaise. Equal expenses store
   * the shares `splitExpenseShares` computed at creation time.
   */
  shares: ReadonlyMap<string, number>;
}

export interface LedgerSettlement {
  fromUserId: string;
  toUserId: string;
  amountPaise: number;
}

export interface LedgerTransfer {
  fromUserId: string;
  toUserId: string;
  amountPaise: number;
}

function assertAmountPaise(amountPaise: number, field: string): void {
  if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
    throw new RangeError(`${field} must be a positive integer count of paise, got ${amountPaise}`);
  }
}

function assertUserId(userId: string, field: string): void {
  if (userId.trim().length === 0) {
    throw new RangeError(`${field} must not be empty`);
  }
}

function uniqueInOrder(ids: readonly string[]): string[] {
  return [...new Set(ids)];
}

/**
 * Equal shares for one expense. Leftover paise go to the earliest
 * participants, so the shares always add up to the expense total and
 * settling a displayed share settles it exactly.
 */
export const deletedMemberPrefix = 'deleted-member-';

export function isDeletedMember(userId: string): boolean {
  return userId.startsWith(deletedMemberPrefix);
}

export function splitExpenseShares(
  amountPaise: number,
  participantIds: readonly string[],
): Map<string, number> {
  assertAmountPaise(amountPaise, 'amountPaise');
  const participants = uniqueInOrder(participantIds);
  if (participants.length === 0) {
    throw new RangeError('participantIds must contain at least one person');
  }
  for (const participantId of participants) {
    assertUserId(participantId, 'participantId');
  }

  const baseShare = Math.floor(amountPaise / participants.length);
  const remainder = amountPaise % participants.length;

  const shares = new Map<string, number>();
  participants.forEach((participantId, index) => {
    shares.set(participantId, baseShare + (index < remainder ? 1 : 0));
  });
  return shares;
}

/**
 * Validate stored exact shares for one expense. Every share must be a safe
 * positive integer, the keys must be exactly the participants, and the shares
 * must add up to the expense total. The running total is checked against the
 * amount at each step so a huge member count cannot overflow past it.
 */
export function validateExpenseShares(
  amountPaise: number,
  participantIds: readonly string[],
  shares: ReadonlyMap<string, number>,
): ReadonlyMap<string, number> {
  assertAmountPaise(amountPaise, 'amountPaise');
  const participants = uniqueInOrder(participantIds);
  if (participants.length === 0) {
    throw new RangeError('participantIds must contain at least one person');
  }
  for (const participantId of participants) {
    assertUserId(participantId, 'participantId');
  }
  if (shares.size !== participants.length) {
    throw new RangeError('shares must cover exactly the participants');
  }
  let totalPaise = 0;
  for (const participantId of participants) {
    const sharePaise = shares.get(participantId);
    if (sharePaise === undefined) {
      throw new RangeError('shares must cover exactly the participants');
    }
    if (!Number.isSafeInteger(sharePaise) || sharePaise <= 0) {
      throw new RangeError(`share for ${participantId} must be a positive integer count of paise`);
    }
    totalPaise += sharePaise;
    if (totalPaise > amountPaise) {
      throw new RangeError('shares must add up to the expense total');
    }
  }
  if (totalPaise !== amountPaise) {
    throw new RangeError('shares must add up to the expense total');
  }
  return shares;
}

/**
 * Net position per person in paise, after every expense and settlement.
 * Settlements fold in here, so an overpayment flips the direction of a
 * transfer with no separate subtraction pass.
 */
export function computeNetPositions(
  expenses: readonly LedgerExpense[],
  settlements: readonly LedgerSettlement[],
): Map<string, number> {
  const netPaise = new Map<string, number>();
  const addNet = (userId: string, paise: number): void => {
    netPaise.set(userId, (netPaise.get(userId) ?? 0) + paise);
  };

  for (const expense of expenses) {
    assertUserId(expense.paidById, 'paidById');
    const shares = validateExpenseShares(
      expense.amountPaise,
      expense.participantIds,
      expense.shares,
    );
    for (const [participantId, share] of shares) {
      if (participantId === expense.paidById) {
        continue; // the payer's own share is not a debt
      }
      addNet(participantId, -share);
      addNet(expense.paidById, share);
    }
  }

  for (const settlement of settlements) {
    assertUserId(settlement.fromUserId, 'fromUserId');
    assertUserId(settlement.toUserId, 'toUserId');
    assertAmountPaise(settlement.amountPaise, 'amountPaise');
    if (settlement.fromUserId === settlement.toUserId) {
      throw new RangeError('a settlement must be between two different people');
    }
    addNet(settlement.fromUserId, settlement.amountPaise);
    addNet(settlement.toUserId, -settlement.amountPaise);
  }

  return netPaise;
}

interface Balance {
  id: string;
  paise: number;
}

/**
 * Match net positions into simplified transfers, largest first, with the
 * user id breaking ties so the result is deterministic for the same input.
 * At most n - 1 transfers for n people with a nonzero position.
 */
export function simplifyTransfers(netPositions: ReadonlyMap<string, number>): LedgerTransfer[] {
  const creditors: Balance[] = [];
  const debtors: Balance[] = [];

  for (const [id, paise] of netPositions) {
    if (paise > 0) {
      creditors.push({ id, paise });
    } else if (paise < 0) {
      debtors.push({ id, paise: -paise });
    }
  }

  const bySizeThenId = (a: Balance, b: Balance): number =>
    b.paise - a.paise || a.id.localeCompare(b.id);
  creditors.sort(bySizeThenId);
  debtors.sort(bySizeThenId);

  const transfers: LedgerTransfer[] = [];
  let debtorIndex = 0;
  let creditorIndex = 0;
  while (debtorIndex < debtors.length && creditorIndex < creditors.length) {
    const debtor = debtors[debtorIndex];
    const creditor = creditors[creditorIndex];
    if (!debtor || !creditor) {
      break;
    }
    const amountPaise = Math.min(debtor.paise, creditor.paise);
    transfers.push({ fromUserId: debtor.id, toUserId: creditor.id, amountPaise });
    debtor.paise -= amountPaise;
    creditor.paise -= amountPaise;
    if (debtor.paise === 0) {
      debtorIndex++;
    }
    if (creditor.paise === 0) {
      creditorIndex++;
    }
  }

  return transfers;
}

/** Net positions in, simplified transfers out. The feed keeps per-expense traceability (D-010). */
export function computeLedgerTransfers(
  expenses: readonly LedgerExpense[],
  settlements: readonly LedgerSettlement[],
): LedgerTransfer[] {
  return simplifyTransfers(computeNetPositions(expenses, settlements));
}
