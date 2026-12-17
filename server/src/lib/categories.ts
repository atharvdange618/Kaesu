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

/** Display labels matching the client picker (src/lib/categories.ts). */
const categoryLabels: Readonly<Record<string, string>> = {
  rent: 'Rent',
  electricity: 'Electricity',
  water: 'Water',
  internet: 'Internet',
  groceries: 'Groceries',
  eating_out: 'Eating out',
  household: 'Household',
  maid: 'Maid',
  transport: 'Transport',
  other: 'Other',
};

export function labelOfCategory(category: string): string {
  return categoryLabels[category] ?? 'Other';
}
