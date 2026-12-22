import type { Expense } from '@/lib/api';
import { labelOfCategory } from '@/lib/categories';

export interface CategorySpend {
  category: string;
  label: string;
  amountPaise: number;
  /** Fraction of the month's total spend, from 0 to 1. */
  ratio: number;
}

export interface TrendPoint {
  monthKey: string;
  label: string;
  groupPaise: number;
  userPaise: number;
}

export function monthKeyFromDate(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

/** Shift a YYYY-MM key by whole months, staying on day 1 so months never overflow. */
export function shiftMonthKey(monthKey: string, delta: number): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) {
    return monthKey;
  }
  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1 + delta;
  const date = new Date(year, monthIndex, 1);
  return monthKeyFromDate(date);
}

/** Short month label like "Dec" for chart axes. */
export function shortMonthLabel(monthKey: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) {
    return monthKey;
  }
  return new Intl.DateTimeFormat('en-IN', { month: 'short' }).format(
    new Date(Number(match[1]), Number(match[2]) - 1, 1),
  );
}

export function categorySpendForMonth(
  expenses: readonly Expense[],
  monthKey: string,
): CategorySpend[] {
  const totals = new Map<string, number>();
  let totalPaise = 0;
  for (const expense of expenses) {
    if (!expense.happenedOn.startsWith(monthKey)) {
      continue;
    }
    totals.set(expense.category, (totals.get(expense.category) ?? 0) + expense.amountPaise);
    totalPaise += expense.amountPaise;
  }
  return [...totals.entries()]
    .map(([category, amountPaise]) => ({
      category,
      label: labelOfCategory(category),
      amountPaise,
      ratio: totalPaise > 0 ? amountPaise / totalPaise : 0,
    }))
    .sort((a, b) => b.amountPaise - a.amountPaise || a.category.localeCompare(b.category));
}

/**
 * Six months ending at endMonthKey, oldest first. Group spend is every
 * expense's full amount; the user's share is their stored participant share
 * in each expense, or zero when they did not share it (ledgers only).
 */
export function sixMonthTrend(
  expenses: readonly Expense[],
  currentUserId: string,
  endMonthKey: string,
): TrendPoint[] {
  const months = [-5, -4, -3, -2, -1, 0].map((delta) => shiftMonthKey(endMonthKey, delta));
  const groups = new Map<string, number>();
  const mine = new Map<string, number>();
  for (const monthKey of months) {
    groups.set(monthKey, 0);
    mine.set(monthKey, 0);
  }
  for (const expense of expenses) {
    const monthKey = expense.happenedOn.slice(0, 7);
    if (!groups.has(monthKey)) {
      continue;
    }
    groups.set(monthKey, (groups.get(monthKey) ?? 0) + expense.amountPaise);
    const share = expense.participants.find((participant) => participant.userId === currentUserId);
    if (share) {
      mine.set(monthKey, (mine.get(monthKey) ?? 0) + share.sharePaise);
    }
  }
  return months.map((monthKey) => ({
    monthKey,
    label: shortMonthLabel(monthKey),
    groupPaise: groups.get(monthKey) ?? 0,
    userPaise: mine.get(monthKey) ?? 0,
  }));
}

export function sharePercent(partPaise: number, totalPaise: number): number {
  if (totalPaise <= 0) {
    return 0;
  }
  return Math.round((partPaise / totalPaise) * 100);
}
