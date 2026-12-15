import { randomBytes, randomUUID } from 'node:crypto';

export function newId(): string {
  return randomUUID();
}

/**
 * Raw invite code, stored server-side so active members can list and reuse
 * live invites (decision D-024). The list endpoint is active-members only,
 * and invites expire after 7 days or on revoke.
 */
export function newInviteCode(): string {
  return randomBytes(24).toString('base64url');
}
