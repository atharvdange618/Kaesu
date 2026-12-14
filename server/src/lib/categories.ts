/** Starter categories locked in decision D-016. */
export const EXPENSE_CATEGORIES = [
  'rent',
  'electricity',
  'water',
  'internet',
  'groceries',
  'eating_out',
  'household',
  'maid',
  'transport',
  'other',
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];
