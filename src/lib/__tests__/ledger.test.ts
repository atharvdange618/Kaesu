import { describe, expect, it } from 'vitest';

import {
  computeLedgerTransfers,
  computeNetPositions,
  simplifyTransfers,
  splitExpenseShares,
  validateExpenseShares,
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
      [
        {
          paidById: 'a',
          participantIds: ['a', 'b', 'c'],
          amountPaise: 3000,
          shares: splitExpenseShares(3000, ['a', 'b', 'c']),
        },
      ],
      [],
    );
    expect(positions.get('a')).toBe(2000);
    expect(positions.get('b')).toBe(-1000);
    expect(positions.get('c')).toBe(-1000);
  });

  it('handles paid-for-other: the payer is not a participant', () => {
    const positions = computeNetPositions(
      [
        {
          paidById: 'a',
          participantIds: ['b'],
          amountPaise: 1000,
          shares: splitExpenseShares(1000, ['b']),
        },
      ],
      [],
    );
    expect(positions.get('a')).toBe(1000);
    expect(positions.get('b')).toBe(-1000);
  });

  it('creates no debt when the payer is the only participant', () => {
    const positions = computeNetPositions(
      [
        {
          paidById: 'a',
          participantIds: ['a'],
          amountPaise: 5000,
          shares: splitExpenseShares(5000, ['a']),
        },
      ],
      [],
    );
    expect(positions.size).toBe(0);
  });

  it('folds a settlement into the same positions', () => {
    const positions = computeNetPositions(
      [
        {
          paidById: 'a',
          participantIds: ['a', 'b', 'c'],
          amountPaise: 3000,
          shares: splitExpenseShares(3000, ['a', 'b', 'c']),
        },
      ],
      [{ fromUserId: 'b', toUserId: 'a', amountPaise: 1000 }],
    );
    expect(positions.get('a')).toBe(1000);
    expect(positions.get('b')).toBe(0);
    expect(positions.get('c')).toBe(-1000);
  });

  it('flips direction when a settlement overpays', () => {
    const positions = computeNetPositions(
      [
        {
          paidById: 'a',
          participantIds: ['b'],
          amountPaise: 1000,
          shares: splitExpenseShares(1000, ['b']),
        },
      ],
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
      computeNetPositions(
        [{ paidById: 'a', participantIds: ['b'], amountPaise: 0, shares: new Map([['b', 1]]) }],
        [],
      ),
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
        {
          paidById: 'a',
          participantIds: ['b'],
          amountPaise: 1000,
          shares: splitExpenseShares(1000, ['b']),
        },
        {
          paidById: 'b',
          participantIds: ['c'],
          amountPaise: 1000,
          shares: splitExpenseShares(1000, ['c']),
        },
        {
          paidById: 'c',
          participantIds: ['a'],
          amountPaise: 1000,
          shares: splitExpenseShares(1000, ['a']),
        },
      ],
      [],
    );
    expect(transfers).toEqual([]);
  });

  it('routes a shared bill as simplified transfers end to end', () => {
    const transfers = computeLedgerTransfers(
      [
        {
          paidById: 'a',
          participantIds: ['a', 'b', 'c'],
          amountPaise: 3000,
          shares: splitExpenseShares(3000, ['a', 'b', 'c']),
        },
      ],
      [{ fromUserId: 'c', toUserId: 'a', amountPaise: 1000 }],
    );
    expect(transfers).toEqual([{ fromUserId: 'b', toUserId: 'a', amountPaise: 1000 }]);
  });
});

describe('validateExpenseShares', () => {
  const participants = ['atharv', 'kamlesh', 'jay'];

  it('accepts exact shares that add up to the total', () => {
    const shares = new Map([
      ['atharv', 2500],
      ['kamlesh', 3500],
      ['jay', 4000],
    ]);
    expect(validateExpenseShares(10000, participants, shares)).toBe(shares);
  });

  it('rejects shares that sum under or over the total', () => {
    const under = new Map([
      ['atharv', 2500],
      ['kamlesh', 3500],
      ['jay', 3999],
    ]);
    const over = new Map([
      ['atharv', 2500],
      ['kamlesh', 3500],
      ['jay', 4001],
    ]);
    expect(() => validateExpenseShares(10000, participants, under)).toThrow(RangeError);
    expect(() => validateExpenseShares(10000, participants, over)).toThrow(RangeError);
  });

  it('rejects shares that do not cover exactly the participants', () => {
    const missing = new Map([
      ['atharv', 2500],
      ['kamlesh', 7500],
    ]);
    const extra = new Map([
      ['atharv', 2500],
      ['kamlesh', 3500],
      ['jay', 3000],
      ['outsider', 1000],
    ]);
    expect(() => validateExpenseShares(10000, participants, missing)).toThrow(RangeError);
    expect(() => validateExpenseShares(10000, participants, extra)).toThrow(RangeError);
  });

  it('rejects zero, negative, fractional, and unsafe shares', () => {
    const withZero = new Map([
      ['atharv', 0],
      ['kamlesh', 6000],
      ['jay', 4000],
    ]);
    const withNegative = new Map([
      ['atharv', -500],
      ['kamlesh', 6500],
      ['jay', 4000],
    ]);
    const withFraction = new Map([
      ['atharv', 2500.5],
      ['kamlesh', 3499.5],
      ['jay', 4000],
    ]);
    expect(() => validateExpenseShares(10000, participants, withZero)).toThrow(RangeError);
    expect(() => validateExpenseShares(10000, participants, withNegative)).toThrow(RangeError);
    expect(() => validateExpenseShares(10000, participants, withFraction)).toThrow(RangeError);
    expect(() =>
      validateExpenseShares(
        10000,
        participants,
        new Map([['atharv', Number.MAX_SAFE_INTEGER + 1]]),
      ),
    ).toThrow(RangeError);
  });

  it('rejects an empty participant list and an invalid amount', () => {
    expect(() => validateExpenseShares(10000, [], new Map())).toThrow(RangeError);
    expect(() => validateExpenseShares(0, participants, new Map([['atharv', 0]]))).toThrow(
      RangeError,
    );
  });
});

describe('computeNetPositions with exact shares', () => {
  it('handles the 100 rupee bill split 25 for Atharv, 35 for Kamlesh the payer, 40 for Jay', () => {
    const positions = computeNetPositions(
      [
        {
          paidById: 'kamlesh',
          participantIds: ['atharv', 'kamlesh', 'jay'],
          amountPaise: 10000,
          shares: new Map([
            ['atharv', 2500],
            ['kamlesh', 3500],
            ['jay', 4000],
          ]),
        },
      ],
      [],
    );
    expect(positions.get('kamlesh')).toBe(6500);
    expect(positions.get('atharv')).toBe(-2500);
    expect(positions.get('jay')).toBe(-4000);
  });

  it('handles exact shares when the payer is not a participant', () => {
    const positions = computeNetPositions(
      [
        {
          paidById: 'a',
          participantIds: ['b', 'c'],
          amountPaise: 1000,
          shares: new Map([
            ['b', 700],
            ['c', 300],
          ]),
        },
      ],
      [],
    );
    expect(positions.get('a')).toBe(1000);
    expect(positions.get('b')).toBe(-700);
    expect(positions.get('c')).toBe(-300);
  });

  it('creates no debt when the payer is the only participant with an exact share', () => {
    const positions = computeNetPositions(
      [
        {
          paidById: 'a',
          participantIds: ['a'],
          amountPaise: 5000,
          shares: new Map([['a', 5000]]),
        },
      ],
      [],
    );
    expect(positions.size).toBe(0);
  });

  it('splits equally when stored shares came from the equal rule', () => {
    const positions = computeNetPositions(
      [
        {
          paidById: 'kamlesh',
          participantIds: ['atharv', 'kamlesh', 'jay'],
          amountPaise: 10000,
          shares: splitExpenseShares(10000, ['atharv', 'kamlesh', 'jay']),
        },
      ],
      [],
    );
    expect(positions.get('atharv')).toBe(-3334);
    expect(positions.get('jay')).toBe(-3333);
    expect(positions.get('kamlesh')).toBe(6667);
  });

  it('keeps positions summing to zero and transfers within n - 1 as members grow', () => {
    for (let memberCount = 2; memberCount <= 9; memberCount++) {
      const participantIds = Array.from({ length: memberCount }, (_, index) => `p${index}`);
      for (const amountPaise of [10000, 9999, 12345, 500]) {
        const shares = new Map<string, number>(
          participantIds.map((id, index) => [
            id,
            index === memberCount - 1 ? amountPaise - (memberCount - 1) : 1,
          ]),
        );
        const expense = {
          paidById: 'p0',
          participantIds,
          amountPaise,
          shares,
        };
        const positions = computeNetPositions([expense], []);
        const netValues = [...positions.values()];
        expect(netValues.reduce((sum, value) => sum + value, 0)).toBe(0);
        expect(positions.get('p0')).toBe(amountPaise - 1);

        const transfers = computeLedgerTransfers([expense], []);
        const nonzeroCount = netValues.filter((value) => value !== 0).length;
        expect(transfers.length).toBeLessThanOrEqual(Math.max(0, nonzeroCount - 1));
        for (const transfer of transfers) {
          expect(transfer.amountPaise).toBeGreaterThan(0);
          positions.set(
            transfer.fromUserId,
            (positions.get(transfer.fromUserId) ?? 0) + transfer.amountPaise,
          );
          positions.set(
            transfer.toUserId,
            (positions.get(transfer.toUserId) ?? 0) - transfer.amountPaise,
          );
        }
        for (const value of positions.values()) {
          expect(value).toBe(0);
        }
      }
    }
  });
});
