/**
 * Push notification helpers (decision D-020). The pure functions live here
 * so they can be unit tested; the native permission and token calls live in
 * src/components/PushNotifications.tsx.
 */

/** SecureStore key holding the token this device last registered. */
export const PUSH_TOKEN_KEY = 'kaesu.push-token';

/** Reads the EAS project id out of the expo config's `extra`, if present. */
export function extractProjectId(extra: unknown): string | null {
  if (typeof extra !== 'object' || extra === null) {
    return null;
  }
  const eas = (extra as { eas?: unknown }).eas;
  if (typeof eas !== 'object' || eas === null) {
    return null;
  }
  const projectId = (eas as { projectId?: unknown }).projectId;
  return typeof projectId === 'string' && projectId.length > 0 ? projectId : null;
}

/**
 * Pulls the ledger id out of a notification's data payload. Ids ride only
 * in `data`, never in the visible title or body (D-020), so a tap without
 * a usable ledger id routes nowhere rather than guessing.
 */
export function ledgerIdFromData(data: unknown): string | null {
  if (typeof data !== 'object' || data === null) {
    return null;
  }
  const ledgerId = (data as { ledgerId?: unknown }).ledgerId;
  return typeof ledgerId === 'string' && ledgerId.length > 0 ? ledgerId : null;
}
