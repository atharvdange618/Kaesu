/**
 * Display labels for the expense categories locked in decision D-016.
 * Keep the keys in step with EXPENSE_CATEGORIES on the server
 * (`server/src/lib/categories.ts`); unknown values fall back to "Other".
 */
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
