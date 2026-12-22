export const LEDGER_NAME_MAX = 80;

export interface FullNameParts {
  firstName: string;
  lastName: string;
}

/** Split a display name for Clerk. Single-word names store an empty last name. */
export function splitFullName(raw: string): FullNameParts | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  const parts = trimmed.split(/\s+/);
  const firstName = parts[0] ?? trimmed;
  return {
    firstName,
    lastName: parts.slice(1).join(' '),
  };
}

/** Return a user-facing message, or null when the ledger name is acceptable. */
export function validateLedgerName(raw: string): string | null {
  const name = raw.trim();
  if (!name) {
    return 'Give the ledger a name first.';
  }
  if (name.length > LEDGER_NAME_MAX) {
    return `Keep the ledger name to ${LEDGER_NAME_MAX} characters or fewer.`;
  }
  return null;
}
