import { and, eq, gt, isNull, or } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';

import { getUserId } from '../auth/auth.js';
import type { Db } from '../db/client.js';
import { invites, ledgers, memberships } from '../db/schema.js';
import { ApiError } from '../lib/errors.js';
import { idempotentRoute } from '../lib/idempotency.js';
import { getMembership } from '../services/ledger-access.js';

const acceptSchema = z.object({
  code: z.string().trim().min(8).max(128),
});

export function createInviteRouter(db: Db): Router {
  const router = Router();

  router.post(
    '/accept',
    idempotentRoute(db, (req) => {
      const userId = getUserId(req);
      const { code } = acceptSchema.parse(req.body);
      const now = new Date();
      const [invite] = db
        .select()
        .from(invites)
        .where(
          and(
            eq(invites.code, code),
            isNull(invites.revokedAt),
            or(isNull(invites.expiresAt), gt(invites.expiresAt, now)),
          ),
        )
        .limit(1)
        .all();
      if (!invite) {
        throw ApiError.notFound('Invite not found');
      }

      const existing = getMembership(db, invite.ledgerId, userId);
      if (existing?.status === 'active') {
        throw ApiError.conflict('Already a member of this ledger');
      }

      if (existing) {
        // Rejoining after leaving: reactivate the same membership row.
        db.update(memberships)
          .set({ status: 'active', leftAt: null })
          .where(and(eq(memberships.ledgerId, invite.ledgerId), eq(memberships.userId, userId)))
          .run();
      } else {
        db.insert(memberships)
          .values({ ledgerId: invite.ledgerId, userId, status: 'active', joinedAt: now })
          .run();
      }

      const [ledger] = db
        .select({ id: ledgers.id, name: ledgers.name })
        .from(ledgers)
        .where(eq(ledgers.id, invite.ledgerId))
        .limit(1)
        .all();
      return { status: 201, body: { ledger } };
    }),
  );

  return router;
}
