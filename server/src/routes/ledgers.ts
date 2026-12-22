import { and, desc, eq, isNull } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';

import { inviteUrl } from '../../../shared/invites.js';
import { getUserId } from '../auth/auth.js';
import type { Db } from '../db/client.js';
import { invites, ledgers, memberships, templates, users } from '../db/schema.js';
import { ApiError } from '../lib/errors.js';
import { idempotentRoute } from '../lib/idempotency.js';
import { newId, newInviteCode } from '../lib/ids.js';
import {
  getLedgerIdParam,
  getMembership,
  requireActiveMember,
  requireLedgerMember,
} from '../services/ledger-access.js';

/**
 * Membership only ever moves to `former` here (D-018). Moving back to active
 * means accepting an invite again, which resets status in the accept route.
 */
const markFormerSchema = z.object({
  status: z.literal('former'),
});

/** Invite links stay valid for 7 days from creation (decision D-024). */
const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function createLedgerRouter(db: Db): Router {
  const router = Router();

  router.post(
    '/',
    idempotentRoute(db, (req) => {
      const userId = getUserId(req);
      const rawName = (req.body as { name?: unknown } | null)?.name;
      const name = typeof rawName === 'string' ? rawName.trim() : '';
      if (!name) {
        throw ApiError.badRequest('Give the ledger a name first.');
      }
      if (name.length > 80) {
        throw ApiError.badRequest('Keep the ledger name to 80 characters or fewer.');
      }
      const ledgerId = newId();
      const now = new Date();
      db.transaction((tx) => {
        tx.insert(ledgers)
          .values({ id: ledgerId, name, createdById: userId, createdAt: now, updatedAt: now })
          .run();
        tx.insert(memberships).values({ ledgerId, userId, status: 'active', joinedAt: now }).run();
      });
      return { status: 201, body: { id: ledgerId, name, createdById: userId } };
    }),
  );

  router.get('/', async (req, res) => {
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
      return {
        id: ledger.id,
        name: ledger.name,
        createdById: ledger.createdById,
        status,
        memberCount: members.length,
      };
    });
    res.json({ ledgers: mine });
  });

  router.delete('/:ledgerId', async (req, res) => {
    const userId = getUserId(req);
    const ledgerId = getLedgerIdParam(req);
    requireLedgerMember(db, ledgerId, userId);
    const [ledger] = db
      .select({ id: ledgers.id, createdById: ledgers.createdById })
      .from(ledgers)
      .where(eq(ledgers.id, ledgerId))
      .limit(1)
      .all();
    if (!ledger) {
      throw ApiError.notFound('Ledger not found');
    }
    if (ledger.createdById !== userId) {
      throw new ApiError(403, 'Only the creator can delete this ledger');
    }
    // Foreign keys cascade to memberships, invites, expenses, settlements,
    // templates and the activity log, so the whole ledger disappears at once.
    db.delete(ledgers).where(eq(ledgers.id, ledgerId)).run();
    res.json({ id: ledgerId });
  });

  router.get('/:ledgerId', async (req, res) => {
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
  });

  router.patch('/:ledgerId/members/:memberId', async (req, res) => {
    const userId = getUserId(req);
    const ledgerId = getLedgerIdParam(req);
    markFormerSchema.parse(req.body);
    const memberId = req.params.memberId;
    if (typeof memberId !== 'string' || memberId.length === 0) {
      throw ApiError.notFound('Member not found');
    }
    const actor = requireLedgerMember(db, ledgerId, userId);
    const target = getMembership(db, ledgerId, memberId);
    if (!target) {
      throw ApiError.notFound('Member not found');
    }
    if (memberId !== userId && actor.status !== 'active') {
      throw new ApiError(403, 'Former members cannot remove other members');
    }
    if (target.status === 'former') {
      throw ApiError.conflict('This member is already a former member');
    }

    // D-018: a former member cannot pay new entries, so bills they paid stop
    // auto-logging instead of landing after they moved out. An active member
    // resumes the template under a new payer.
    const leftAt = new Date();
    db.transaction((tx) => {
      tx.update(memberships)
        .set({ status: 'former', leftAt })
        .where(and(eq(memberships.ledgerId, ledgerId), eq(memberships.userId, memberId)))
        .run();
      tx.update(templates)
        .set({ paused: true })
        .where(
          and(
            eq(templates.ledgerId, ledgerId),
            eq(templates.paidById, memberId),
            eq(templates.paused, false),
          ),
        )
        .run();
    });
    res.json({ userId: memberId, status: 'former', leftAt });
  });

  router.post('/:ledgerId/invites', async (req, res) => {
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
    res.status(201).json({ id: inviteId, code, url: inviteUrl(code), expiresAt });
  });

  router.get('/:ledgerId/invites', async (req, res) => {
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
    const listed = rows.map((row) => ({ ...row, url: inviteUrl(row.code) }));
    res.json({ invites: listed });
  });

  router.post('/:ledgerId/invites/:inviteId/revoke', async (req, res) => {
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
  });

  return router;
}
