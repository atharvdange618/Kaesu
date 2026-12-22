import type { Expense, Settlement } from '@/lib/api';

interface TransferParties {
  fromUserId: string;
  toUserId: string;
}

export function transfersForUser<T extends TransferParties>(
  transfers: readonly T[],
  userId: string,
): T[] {
  return transfers.filter(
    ({ fromUserId, toUserId }) => fromUserId === userId || toUserId === userId,
  );
}

export function transferLabel(
  { fromUserId, toUserId }: TransferParties,
  userId: string,
  nameOf: (id: string) => string,
): string {
  const payer = fromUserId === userId ? 'You pay' : `${nameOf(fromUserId)} pays`;
  return `${payer} ${toUserId === userId ? 'you' : nameOf(toUserId)}`;
}

export interface SharePaymentStatus {
  userId: string;
  sharePaise: number;
  paidPaise: number;
  remainingPaise: number;
  isPayer: boolean;
  fullyPaid: boolean;
}

export interface ExpenseTracking {
  shares: SharePaymentStatus[];
  linkedSettlements: Settlement[];
  /** Non-payer participants whose share is tracked, plus how many finished paying. */
  payableCount: number;
  paidCount: number;
}

/**
 * Active settlements linked to an expense only count when they pay the
 * expense's payer from someone who actually shares the bill (D-028).
 */
export function linkedSettlementsForExpense(
  expense: Expense,
  settlements: readonly Settlement[],
): Settlement[] {
  const participantIds = new Set(expense.participants.map((participant) => participant.userId));
  return settlements.filter(
    (settlement) =>
      settlement.ledgerId === expense.ledgerId &&
      settlement.expenseId === expense.id &&
      settlement.toUserId === expense.paidById &&
      settlement.fromUserId !== expense.paidById &&
      participantIds.has(settlement.fromUserId),
  );
}

export function trackExpense(
  expense: Expense,
  settlements: readonly Settlement[],
): ExpenseTracking {
  const linked = linkedSettlementsForExpense(expense, settlements);
  const paidByUser = new Map<string, number>();
  for (const settlement of linked) {
    paidByUser.set(
      settlement.fromUserId,
      (paidByUser.get(settlement.fromUserId) ?? 0) + settlement.amountPaise,
    );
  }

  const shares: SharePaymentStatus[] = expense.participants.map((participant) => {
    const isPayer = participant.userId === expense.paidById;
    const paidPaise = isPayer
      ? participant.sharePaise
      : Math.min(participant.sharePaise, paidByUser.get(participant.userId) ?? 0);
    const remainingPaise = participant.sharePaise - paidPaise;
    return {
      userId: participant.userId,
      sharePaise: participant.sharePaise,
      paidPaise,
      remainingPaise,
      isPayer,
      fullyPaid: remainingPaise === 0,
    };
  });

  const payable = shares.filter((share) => !share.isPayer);
  return {
    shares,
    linkedSettlements: linked,
    payableCount: payable.length,
    paidCount: payable.filter((share) => share.fullyPaid).length,
  };
}

/** Short progress label for list rows, or null when no one owes a share. */
export function expenseProgressLabel(tracking: ExpenseTracking): string | null {
  if (tracking.payableCount === 0) {
    return null;
  }
  return `${tracking.paidCount} of ${tracking.payableCount} paid`;
}
