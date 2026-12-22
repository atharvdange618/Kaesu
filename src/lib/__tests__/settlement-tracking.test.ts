import { describe, expect, it } from 'vitest';

import type { Expense, Settlement } from '../api';
import {
  expenseProgressLabel,
  linkedSettlementsForExpense,
  trackExpense,
  transferLabel,
  transfersForUser,
} from '../settlement-tracking';

describe('personal transfers', () => {
  it('shows transfers sent or received by the current member', () => {
    const outgoing = { fromUserId: 'me', toUserId: 'maya' };
    const incoming = { fromUserId: 'maya', toUserId: 'me' };
    const unrelated = { fromUserId: 'lee', toUserId: 'maya' };
    expect(transfersForUser([outgoing, unrelated, incoming], 'me')).toEqual([outgoing, incoming]);
    expect(transfersForUser([unrelated], 'me')).toEqual([]);
  });

  it('uses the correct verb and pronoun for either direction', () => {
    const nameOf = () => 'Maya';
    expect(transferLabel({ fromUserId: 'me', toUserId: 'maya' }, 'me', nameOf)).toBe(
      'You pay Maya',
    );
    expect(transferLabel({ fromUserId: 'maya', toUserId: 'me' }, 'me', nameOf)).toBe(
      'Maya pays you',
    );
  });
});

function expense(overrides: Partial<Expense> = {}): Expense {
  return {
    id: 'e1',
    ledgerId: 'l1',
    paidById: 'payer',
    paidByName: 'Payer',
    participantIds: ['payer', 'a', 'b'],
    participants: [
      { userId: 'payer', sharePaise: 1000 },
      { userId: 'a', sharePaise: 1000 },
      { userId: 'b', sharePaise: 1000 },
    ],
    amountPaise: 3000,
    category: 'groceries',
    note: 'bill',
    happenedOn: '2026-12-01',
    ...overrides,
  };
}

function settlement(overrides: Partial<Settlement> = {}): Settlement {
  return {
    id: 's1',
    ledgerId: 'l1',
    fromUserId: 'a',
    toUserId: 'payer',
    fromUserName: 'A',
    toUserName: 'Payer',
    amountPaise: 500,
    paidOn: '2026-12-02',
    note: '',
    utr: null,
    expenseId: 'e1',
    ...overrides,
  };
}

describe('expense settlement tracking', () => {
  it('counts only linked payments to the payer from non-payer participants', () => {
    const bill = expense();
    const linked = linkedSettlementsForExpense(bill, [
      settlement(),
      settlement({ id: 's2', expenseId: null }),
      settlement({ id: 's3', toUserId: 'b' }),
      settlement({ id: 's4', fromUserId: 'outsider' }),
      settlement({ id: 's5', ledgerId: 'l2' }),
      settlement({ id: 's6', fromUserId: 'payer', amountPaise: 100 }),
    ]);

    expect(linked.map((item) => item.id)).toEqual(['s1']);
  });

  it('tracks partial and full payments per share and ignores the payer share', () => {
    const tracking = trackExpense(expense(), [
      settlement({ id: 's1', fromUserId: 'a', amountPaise: 500 }),
      settlement({ id: 's2', fromUserId: 'a', amountPaise: 500 }),
      settlement({ id: 's3', fromUserId: 'b', amountPaise: 400 }),
    ]);

    expect(tracking.payableCount).toBe(2);
    expect(tracking.paidCount).toBe(1);
    expect(expenseProgressLabel(tracking)).toBe('1 of 2 paid');
    expect(
      tracking.shares.map(({ userId, paidPaise, remainingPaise, fullyPaid, isPayer }) => ({
        userId,
        paidPaise,
        remainingPaise,
        fullyPaid,
        isPayer,
      })),
    ).toEqual([
      { userId: 'payer', paidPaise: 1000, remainingPaise: 0, fullyPaid: true, isPayer: true },
      { userId: 'a', paidPaise: 1000, remainingPaise: 0, fullyPaid: true, isPayer: false },
      { userId: 'b', paidPaise: 400, remainingPaise: 600, fullyPaid: false, isPayer: false },
    ]);
  });

  it('hides the progress label when the payer is the only participant', () => {
    const tracking = trackExpense(
      expense({
        participantIds: ['payer'],
        participants: [{ userId: 'payer', sharePaise: 3000 }],
      }),
      [],
    );

    expect(tracking.payableCount).toBe(0);
    expect(expenseProgressLabel(tracking)).toBeNull();
  });
});
