import { and, desc, eq, isNull } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';

import { getUserId } from '../auth/auth.js';
import type { Db } from '../db/client.js';
import { invites, ledgers, memberships, users } from '../db/schema.js';
import { ApiError, asyncHandler } from '../lib/errors.js';
import { newId, newInviteCode } from '../lib/ids.js';
import {
  getLedgerIdParam,
  requireActiveMember,
  requireLedgerMember,
} from '../services/ledger-access.js';

const createLedgerSchema = z.object({
  name: z.string().trim().min(1).max(80),
});

/** Invite links stay valid for 7 days from creation (decision D-024). */
const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function createLedgerRouter(db: Db): Router {
  const router = Router();

  router.post(
    '/',
    asyncHandler(async (req, res) => {
      const userId = getUserId(req);
      const { name } = createLedgerSchema.parse(req.body);
      const ledgerId = newId();
      const now = new Date();
      db.transaction((tx) => {
        tx.insert(ledgers)
          .values({ id: ledgerId, name, createdById: userId, createdAt: now, updatedAt: now })
          .run();
        tx.insert(memberships).values({ ledgerId, userId, status: 'active', joinedAt: now }).run();
      });
      res.status(201).json({ id: ledgerId, name, createdById: userId });
    }),
  );

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const userId = getUserId(req);
      const rows = db
        .select({ ledger: ledgers, status: memberships.status })
        .from(memberships)
        .innerJoin(ledgers, eq(memberships.ledgerId, ledgers.id))
        .where(eq(memberships.userId, userId))
        .all();
      const mine = rows.map(({ ledger, status }) => {
        const members = db
          .select({ userId: memberships.userId })
          .from(memberships)
          .where(eq(memberships.ledgerId, ledger.id))
          .all();
        return { id: ledger.id, name: ledger.name, status, memberCount: members.length };
      });
      res.json({ ledgers: mine });
    }),
  );

  router.get(
    '/:ledgerId',
    asyncHandler(async (req, res) => {
      const userId = getUserId(req);
      const ledgerId = getLedgerIdParam(req);
      requireLedgerMember(db, ledgerId, userId);
      const [ledger] = db.select().from(ledgers).where(eq(ledgers.id, ledgerId)).limit(1).all();
      if (!ledger) {
        throw ApiError.notFound('Ledger not found');
      }
      const members = db
        .select({
          userId: users.id,
          name: users.name,
          email: users.email,
          upiId: users.upiId,
          status: memberships.status,
          joinedAt: memberships.joinedAt,
        })
        .from(memberships)
        .innerJoin(users, eq(memberships.userId, users.id))
        .where(eq(memberships.ledgerId, ledgerId))
        .all();
      res.json({ ledger, members });
    }),
  );

  router.post(
    '/:ledgerId/invites',
    asyncHandler(async (req, res) => {
      const userId = getUserId(req);
      const ledgerId = getLedgerIdParam(req);
      requireActiveMember(db, ledgerId, userId);
      const code = newInviteCode();
      const inviteId = newId();
      const expiresAt = new Date(Date.now() + INVITE_TTL_MS);
      db.insert(invites)
        .values({
          id: inviteId,
          ledgerId,
          code,
          createdById: userId,
          expiresAt,
        })
        .run();
      res.status(201).json({ id: inviteId, code, url: `kaesu://join/${code}`, expiresAt });
    }),
  );

  router.get(
    '/:ledgerId/invites',
    asyncHandler(async (req, res) => {
      const userId = getUserId(req);
      const ledgerId = getLedgerIdParam(req);
      requireActiveMember(db, ledgerId, userId);
      const rows = db
        .select({
          id: invites.id,
          code: invites.code,
          createdById: invites.createdById,
          createdByName: users.name,
          createdAt: invites.createdAt,
          expiresAt: invites.expiresAt,
        })
        .from(invites)
        .innerJoin(users, eq(invites.createdById, users.id))
        .where(and(eq(invites.ledgerId, ledgerId), isNull(invites.revokedAt)))
        .orderBy(desc(invites.createdAt))
        .all();
      const listed = rows.map((row) => ({ ...row, url: `kaesu://join/${row.code}` }));
      res.json({ invites: listed });
    }),
  );

  router.post(
    '/:ledgerId/invites/:inviteId/revoke',
    asyncHandler(async (req, res) => {
      const userId = getUserId(req);
      const ledgerId = getLedgerIdParam(req);
      requireActiveMember(db, ledgerId, userId);
      const inviteIdParam = req.params.inviteId;
      if (typeof inviteIdParam !== 'string' || inviteIdParam.length === 0) {
        throw ApiError.notFound('Invite not found');
      }
      const [invite] = db
        .select({ id: invites.id, revokedAt: invites.revokedAt })
        .from(invites)
        .where(and(eq(invites.id, inviteIdParam), eq(invites.ledgerId, ledgerId)))
        .limit(1)
        .all();
      if (!invite) {
        throw ApiError.notFound('Invite not found');
      }
      const revokedAt = invite.revokedAt ?? new Date();
      if (!invite.revokedAt) {
        db.update(invites).set({ revokedAt }).where(eq(invites.id, invite.id)).run();
      }
      res.json({ id: invite.id, revokedAt });
    }),
  );

  return router;
}
