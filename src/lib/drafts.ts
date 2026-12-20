/** SecureStore drafts belong to the signed-in author, even in a shared ledger. */
export function draftStorageKey(
  userId: string,
  kind: 'expense' | 'settlement',
  ...ids: string[]
): string | null {
  if (!userId || ids.some((id) => !id)) return null;
  return ['kaesu.draft.v2', userId, kind, ...ids].join('.');
}
