import { createHash, randomBytes, randomUUID } from 'node:crypto';

export function newId(): string {
  return randomUUID();
}

/** Raw invite code, shown to the creating member once. Only its hash is stored. */
export function newInviteCode(): string {
  return randomBytes(24).toString('base64url');
}

export function hashInviteCode(code: string): string {
  return createHash('sha256').update(code).digest('hex');
}
