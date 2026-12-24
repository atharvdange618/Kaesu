export type ClerkFactor = 'email_code' | 'password';

export function preferredClerkFactor(
  factors: readonly { strategy: string }[] | null | undefined,
  preferred: ClerkFactor = 'email_code',
): ClerkFactor | undefined {
  const fallback = preferred === 'email_code' ? 'password' : 'email_code';
  if (factors?.some(({ strategy }) => strategy === preferred)) return preferred;
  if (factors?.some(({ strategy }) => strategy === fallback)) return fallback;
}
