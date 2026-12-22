import { describe, expect, it } from 'vitest';

import type { Expense } from '../api';
import {
  categorySpendForMonth,
  monthKeyFromDate,
  sharePercent,
  shiftMonthKey,
  shortMonthLabel,
  sixMonthTrend,
} from '../charts';

function expense(overrides: Partial<Expense> = {}): Expense {
  return {
    id: 'e1',
    ledgerId: 'l1',
    paidById: 'me',
    paidByName: 'Me',
    participantIds: ['me', 'other'],
    participants: [
      { userId: 'me', sharePaise: 600 },
      { userId: 'other', sharePaise: 400 },
    ],
    amountPaise: 1000,
    category: 'groceries',
    note: '',
    happenedOn: '2026-12-05',
    ...overrides,
  };
}

describe('chart helpers', () => {
  it('moves between month keys across year boundaries', () => {
    expect(shiftMonthKey('2026-01', -1)).toBe('2025-12');
    expect(shiftMonthKey('2026-12', 1)).toBe('2027-01');
    expect(monthKeyFromDate(new Date(2026, 11, 22))).toBe('2026-12');
    expect(shortMonthLabel('2026-12')).toBe('Dec');
  });

  it('sums category spend for the selected month across ledgers, sorted by amount', () => {
    const spend = categorySpendForMonth(
      [
        expense({ id: 'a', ledgerId: 'l1', category: 'rent', amountPaise: 3000 }),
        expense({ id: 'b', ledgerId: 'l2', category: 'groceries', amountPaise: 1000 }),
        expense({ id: 'c', ledgerId: 'l2', category: 'groceries', amountPaise: 1000 }),
        expense({
          id: 'd',
          ledgerId: 'l2',
          category: 'rent',
          amountPaise: 9999,
          happenedOn: '2026-11-30',
        }),
      ],
      '2026-12',
    );

    expect(spend.map(({ category, amountPaise }) => ({ category, amountPaise }))).toEqual([
      { category: 'rent', amountPaise: 3000 },
      { category: 'groceries', amountPaise: 2000 },
    ]);
    expect(spend[0]?.ratio).toBeCloseTo(0.6);
    expect(spend[1]?.ratio).toBeCloseTo(0.4);
  });

  it('builds a six-month group and user-share trend', () => {
    const trend = sixMonthTrend(
      [
        expense({ id: 'a', amountPaise: 1000, happenedOn: '2026-07-01' }),
        expense({
          id: 'b',
          amountPaise: 2000,
          happenedOn: '2026-12-10',
          paidById: 'other',
          paidByName: 'Other',
          participants: [{ userId: 'other', sharePaise: 2000 }],
        }),
        expense({
          id: 'c',
          amountPaise: 500,
          happenedOn: '2026-06-30',
        }),
        expense({
          id: 'd',
          ledgerId: 'l2',
          amountPaise: 1000,
          happenedOn: '2026-11-15',
          participants: [
            { userId: 'me', sharePaise: 250 },
            { userId: 'other', sharePaise: 750 },
          ],
        }),
      ],
      'me',
      '2026-12',
    );

    expect(trend.map((point) => point.monthKey)).toEqual([
      '2026-07',
      '2026-08',
      '2026-09',
      '2026-10',
      '2026-11',
      '2026-12',
    ]);
    expect(trend[0]).toMatchObject({ groupPaise: 1000, userPaise: 600 });
    expect(trend[4]).toMatchObject({ groupPaise: 1000, userPaise: 250 });
    expect(trend[5]).toMatchObject({ groupPaise: 2000, userPaise: 0 });
    expect(sharePercent(600, 1000)).toBe(60);
    expect(sharePercent(1, 0)).toBe(0);
  });
});
