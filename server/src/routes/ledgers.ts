import { eq } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';

import { getUserId } from '../auth/auth.js';
import type { Db } from '../db/client.js';
import { invites, ledgers, memberships, users } from '../db/schema.js';
import { ApiError, asyncHandler } from '../lib/errors.js';
import { hashInviteCode, newId, newInviteCode } from '../lib/ids.js';
import {
  getLedgerIdParam,
  requireActiveMember,
  requireLedgerMember,
} from '../services/ledger-access.js';

const createLedgerSchema = z.object({
  name: z.string().trim().min(1).max(80),
});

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
      db.insert(invites)
        .values({
          id: newId(),
          ledgerId,
          codeHash: hashInviteCode(code),
          createdById: userId,
        })
        .run();
      res.status(201).json({ code, url: `kaesu://join/${code}` });
    }),
  );

  return router;
}
