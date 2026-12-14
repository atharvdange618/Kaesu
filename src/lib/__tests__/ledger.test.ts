import { describe, expect, it } from 'vitest';

import {
  computeLedgerTransfers,
  computeNetPositions,
  simplifyTransfers,
  splitExpenseShares,
} from '@/lib/ledger';

describe('splitExpenseShares', () => {
  it('splits evenly when the amount divides cleanly', () => {
    const shares = splitExpenseShares(9000, ['a', 'b', 'c']);
    expect(shares.get('a')).toBe(3000);
    expect(shares.get('b')).toBe(3000);
    expect(shares.get('c')).toBe(3000);
  });

  it('gives leftover paise to the earliest participants and still sums to the total', () => {
    const shares = splitExpenseShares(10000, ['a', 'b', 'c']);
    expect(shares.get('a')).toBe(3334);
    expect(shares.get('b')).toBe(3333);
    expect(shares.get('c')).toBe(3333);
    const total = [...shares.values()].reduce((sum, share) => sum + share, 0);
    expect(total).toBe(10000);
  });

  it('gives the full amount to a single participant', () => {
    const shares = splitExpenseShares(12345, ['a']);
    expect(shares).toEqual(new Map([['a', 12345]]));
  });

  it('dedupes repeated participants, keeping first-seen order', () => {
    const shares = splitExpenseShares(1001, ['a', 'b', 'a']);
    expect(shares.size).toBe(2);
    expect(shares.get('a')).toBe(501);
    expect(shares.get('b')).toBe(500);
  });

  it('rejects zero, negative, fractional, and unsafe amounts', () => {
    expect(() => splitExpenseShares(0, ['a'])).toThrow(RangeError);
    expect(() => splitExpenseShares(-500, ['a'])).toThrow(RangeError);
    expect(() => splitExpenseShares(1050.5, ['a', 'b'])).toThrow(RangeError);
    expect(() => splitExpenseShares(Number.MAX_SAFE_INTEGER + 1, ['a'])).toThrow(RangeError);
  });

  it('rejects an empty participant list', () => {
    expect(() => splitExpenseShares(1000, [])).toThrow(RangeError);
  });
});

describe('computeNetPositions', () => {
  it('credits the payer and debits every other participant', () => {
    const positions = computeNetPositions(
      [{ paidById: 'a', participantIds: ['a', 'b', 'c'], amountPaise: 3000 }],
      [],
    );
    expect(positions.get('a')).toBe(2000);
    expect(positions.get('b')).toBe(-1000);
    expect(positions.get('c')).toBe(-1000);
  });

  it('handles paid-for-other: the payer is not a participant', () => {
    const positions = computeNetPositions(
      [{ paidById: 'a', participantIds: ['b'], amountPaise: 1000 }],
      [],
    );
    expect(positions.get('a')).toBe(1000);
    expect(positions.get('b')).toBe(-1000);
  });

  it('creates no debt when the payer is the only participant', () => {
    const positions = computeNetPositions(
      [{ paidById: 'a', participantIds: ['a'], amountPaise: 5000 }],
      [],
    );
    expect(positions.size).toBe(0);
  });

  it('folds a settlement into the same positions', () => {
    const positions = computeNetPositions(
      [{ paidById: 'a', participantIds: ['a', 'b', 'c'], amountPaise: 3000 }],
      [{ fromUserId: 'b', toUserId: 'a', amountPaise: 1000 }],
    );
    expect(positions.get('a')).toBe(1000);
    expect(positions.get('b')).toBe(0);
    expect(positions.get('c')).toBe(-1000);
  });

  it('flips direction when a settlement overpays', () => {
    const positions = computeNetPositions(
      [{ paidById: 'a', participantIds: ['b'], amountPaise: 1000 }],
      [{ fromUserId: 'b', toUserId: 'a', amountPaise: 1500 }],
    );
    expect(positions.get('a')).toBe(-500);
    expect(positions.get('b')).toBe(500);
  });

  it('returns an empty map for no expenses and no settlements', () => {
    expect(computeNetPositions([], []).size).toBe(0);
  });

  it('rejects a settlement from a person to themselves', () => {
    expect(() =>
      computeNetPositions([], [{ fromUserId: 'a', toUserId: 'a', amountPaise: 100 }]),
    ).toThrow(RangeError);
  });

  it('rejects invalid expense and settlement amounts', () => {
    expect(() =>
      computeNetPositions([{ paidById: 'a', participantIds: ['b'], amountPaise: 0 }], []),
    ).toThrow(RangeError);
    expect(() =>
      computeNetPositions([], [{ fromUserId: 'b', toUserId: 'a', amountPaise: -1 }]),
    ).toThrow(RangeError);
  });
});

describe('simplifyTransfers', () => {
  it('matches each debtor to the creditor with one transfer per nonzero pair', () => {
    const transfers = simplifyTransfers(
      new Map([
        ['a', 2000],
        ['b', -1000],
        ['c', -1000],
      ]),
    );
    expect(transfers).toEqual([
      { fromUserId: 'b', toUserId: 'a', amountPaise: 1000 },
      { fromUserId: 'c', toUserId: 'a', amountPaise: 1000 },
    ]);
  });

  it('uses at most n - 1 transfers and splits large debts across creditors', () => {
    const transfers = simplifyTransfers(
      new Map([
        ['a', 3000],
        ['b', 2000],
        ['c', -4000],
        ['d', -1000],
      ]),
    );
    expect(transfers.length).toBeLessThanOrEqual(3);
    expect(transfers).toEqual([
      { fromUserId: 'c', toUserId: 'a', amountPaise: 3000 },
      { fromUserId: 'c', toUserId: 'b', amountPaise: 1000 },
      { fromUserId: 'd', toUserId: 'b', amountPaise: 1000 },
    ]);
  });

  it('returns nothing when every position is zero', () => {
    expect(
      simplifyTransfers(
        new Map([
          ['a', 0],
          ['b', 0],
        ]),
      ),
    ).toEqual([]);
    expect(simplifyTransfers(new Map())).toEqual([]);
  });
});

describe('computeLedgerTransfers', () => {
  it('cancels a debt chain that nets to zero', () => {
    const transfers = computeLedgerTransfers(
      [
        { paidById: 'a', participantIds: ['b'], amountPaise: 1000 },
        { paidById: 'b', participantIds: ['c'], amountPaise: 1000 },
        { paidById: 'c', participantIds: ['a'], amountPaise: 1000 },
      ],
      [],
    );
    expect(transfers).toEqual([]);
  });

  it('routes a shared bill as simplified transfers end to end', () => {
    const transfers = computeLedgerTransfers(
      [{ paidById: 'a', participantIds: ['a', 'b', 'c'], amountPaise: 3000 }],
      [{ fromUserId: 'c', toUserId: 'a', amountPaise: 1000 }],
    );
    expect(transfers).toEqual([{ fromUserId: 'b', toUserId: 'a', amountPaise: 1000 }]);
  });
});
