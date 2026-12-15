import { and, eq } from 'drizzle-orm';
import type { Request } from 'express';

import type { Db } from '../db/client.js';
import { memberships } from '../db/schema.js';
import { ApiError } from '../lib/errors.js';

export type MembershipStatus = 'active' | 'former';

/** Express 5 types route params as string | string[]. Only a plain string is a ledger id. */
export function getLedgerIdParam(req: Request): string {
  const value = req.params.ledgerId;
  if (typeof value !== 'string' || value.length === 0) {
    throw ApiError.notFound('Ledger not found');
  }
  return value;
}

export interface MembershipRow {
  status: MembershipStatus;
}

export function getMembership(db: Db, ledgerId: string, userId: string): MembershipRow | undefined {
  const [row] = db
    .select({ status: memberships.status })
    .from(memberships)
    .where(and(eq(memberships.ledgerId, ledgerId), eq(memberships.userId, userId)))
    .limit(1)
    .all();
  return row;
}

/** Any member, active or former. Non-members get 404 so ledger ids cannot be probed. */
export function requireLedgerMember(db: Db, ledgerId: string, userId: string): MembershipRow {
  const membership = getMembership(db, ledgerId, userId);
  if (!membership) {
    throw ApiError.notFound('Ledger not found');
  }
  return membership;
}

export function requireActiveMember(db: Db, ledgerId: string, userId: string): MembershipRow {
  const membership = requireLedgerMember(db, ledgerId, userId);
  if (membership.status !== 'active') {
    throw new ApiError(403, 'Former members cannot make changes');
  }
  return membership;
}

/** Every id must belong to an active member of the ledger. */
export function assertActiveMembers(db: Db, ledgerId: string, userIds: readonly string[]): void {
  for (const userId of userIds) {
    const membership = getMembership(db, ledgerId, userId);
    if (!membership || membership.status !== 'active') {
      throw ApiError.badRequest(`User ${userId} is not an active member of this ledger`);
    }
  }
}

/**
 * Edit rule: people already on the entry may stay at any status, so a bill
 * stays fixable after a roommate moves out. Anyone new must be active.
 */
export function assertEditableMembers(
  db: Db,
  ledgerId: string,
  newIds: readonly string[],
  predecessorIds: readonly string[],
): void {
  const predecessors = new Set(predecessorIds);
  for (const userId of newIds) {
    if (predecessors.has(userId)) {
      if (!getMembership(db, ledgerId, userId)) {
        throw ApiError.badRequest(`User ${userId} is not a member of this ledger`);
      }
    } else {
      assertActiveMembers(db, ledgerId, [userId]);
    }
  }
}

/** Every id must belong to the ledger at any status (settlements may involve former members). */
export function assertLedgerMembers(db: Db, ledgerId: string, userIds: readonly string[]): void {
  for (const userId of userIds) {
    if (!getMembership(db, ledgerId, userId)) {
      throw ApiError.badRequest(`User ${userId} is not a member of this ledger`);
    }
  }
}
