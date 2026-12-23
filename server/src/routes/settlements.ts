import { and, desc, eq, isNull } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { isDeletedMember } from '../../../shared/ledger.js';

import { getUserId } from '../auth/auth.js';
import type { Db } from '../db/client.js';
import { activityLog, expenseParticipants, expenses, settlements, users } from '../db/schema.js';
import { ApiError } from '../lib/errors.js';
import { idempotentRoute } from '../lib/idempotency.js';
import { newId } from '../lib/ids.js';
import { amountPaiseSchema, dateStringSchema, userIdSchema } from '../lib/validate.js';
import {
  activityRowValues,
  diffSettlement,
  type SettlementSnapshot,
} from '../services/activity.js';
import {
  dispatchNotification,
  notifySettlementCreated,
  notifySettlementDeleted,
  notifySettlementUpdated,
} from '../services/notifications.js';
import {
  assertLedgerMembers,
  getLedgerIdParam,
  requireLedgerMember,
} from '../services/ledger-access.js';

const settlementInputSchema = z
  .object({
    fromUserId: userIdSchema,
    toUserId: userIdSchema,
    amountPaise: amountPaiseSchema,
    paidOn: dateStringSchema,
    note: z.string().trim().max(280).default(''),
    utr: z.string().trim().min(1).max(64).optional(),
    expenseId: z.string().trim().min(1).max(64).nullable().optional(),
  })
  .refine((value) => value.fromUserId !== value.toUserId, {
    message: 'fromUserId and toUserId must differ',
    path: ['toUserId'],
  });

function getSettlementIdParam(req: Request): string {
  const value = req.params.settlementId;
  if (typeof value !== 'string' || value.length === 0) {
    throw ApiError.notFound('Settlement not found');
  }
  return value;
}

/**
 * A linked payment settles one non-payer share of an expense (D-028). It must
 * go from a participant to the expense's payer, stay in the same ledger, and
 * never exceed what is still unpaid for that share.
 */
function assertExpenseLink(
  db: Db,
  ledgerId: string,
  link: {
    expenseId: string;
    fromUserId: string;
    toUserId: string;
    amountPaise: number;
  },
  excludeSettlementId?: string,
): void {
  const [expense] = db
    .select({
      id: expenses.id,
      paidById: expenses.paidById,
    })
    .from(expenses)
    .where(
      and(
        eq(expenses.id, link.expenseId),
        eq(expenses.ledgerId, ledgerId),
        isNull(expenses.deletedAt),
      ),
    )
    .limit(1)
    .all();
  if (!expense) {
    throw ApiError.badRequest('That expense could not be found in this ledger.');
  }
  if (link.toUserId !== expense.paidById) {
    throw ApiError.badRequest('A linked payment must go to the person who paid that expense.');
  }
  const [participant] = db
    .select({ sharePaise: expenseParticipants.sharePaise })
    .from(expenseParticipants)
    .where(
      and(
        eq(expenseParticipants.expenseId, expense.id),
        eq(expenseParticipants.userId, link.fromUserId),
      ),
    )
    .limit(1)
    .all();
  if (!participant) {
    throw ApiError.badRequest('Only someone who shares that expense can mark it paid.');
  }
  if (link.fromUserId === expense.paidById) {
    throw ApiError.badRequest('The payer already covers their own share.');
  }
  const shareRows = db
    .select({
      id: settlements.id,
      fromUserId: settlements.fromUserId,
      amountPaise: settlements.amountPaise,
    })
    .from(settlements)
    .where(and(eq(settlements.expenseId, expense.id), isNull(settlements.deletedAt)))
    .all();
  const paidForShare = shareRows
    .filter(
      (settlement) =>
        settlement.id !== excludeSettlementId && settlement.fromUserId === link.fromUserId,
    )
    .reduce((sum, settlement) => sum + settlement.amountPaise, 0);
  const remainingPaise = participant.sharePaise - paidForShare;
  if (remainingPaise <= 0) {
    throw ApiError.badRequest('That share is already paid off.');
  }
  if (link.amountPaise > remainingPaise) {
    throw ApiError.badRequest('That is more than the unpaid share for this expense.');
  }
}

function loadSettlementSnapshot(
  db: Db,
  ledgerId: string,
  settlementId: string,
): SettlementSnapshot {
  const [settlement] = db
    .select()
    .from(settlements)
    .where(
      and(
        eq(settlements.id, settlementId),
        eq(settlements.ledgerId, ledgerId),
        isNull(settlements.deletedAt),
      ),
    )
    .limit(1)
    .all();
  if (!settlement) {
    throw ApiError.notFound('Settlement not found');
  }
  return {
    id: settlement.id,
    ledgerId: settlement.ledgerId,
    fromUserId: settlement.fromUserId,
    toUserId: settlement.toUserId,
    amountPaise: settlement.amountPaise,
    paidOn: settlement.paidOn,
    note: settlement.note,
    utr: settlement.utr,
    expenseId: settlement.expenseId,
  };
}

export function createSettlementRouter(db: Db): Router {
  const router = Router();

  router.post(
    '/:ledgerId/settlements',
    idempotentRoute(db, (req) => {
      const userId = getUserId(req);
      const ledgerId = getLedgerIdParam(req);
      const input = settlementInputSchema.parse(req.body);

      // Any active member may record; a former member may only record their own payment.
      const actor = requireLedgerMember(db, ledgerId, userId);
      if (isDeletedMember(input.fromUserId) || isDeletedMember(input.toUserId)) {
        throw ApiError.conflict('You cannot record a new settlement with a deleted account.');
      }
      const actorIsParty = userId === input.fromUserId || userId === input.toUserId;
      if (actor.status !== 'active' && !actorIsParty) {
        throw new ApiError(403, 'Former members can only record their own settlements');
      }
      assertLedgerMembers(db, ledgerId, [input.fromUserId, input.toUserId]);
      const expenseId = input.expenseId ?? null;
      if (expenseId) {
        assertExpenseLink(db, ledgerId, {
          expenseId,
          fromUserId: input.fromUserId,
          toUserId: input.toUserId,
          amountPaise: input.amountPaise,
        });
      }

      const settlementId = newId();
      const utr = input.utr ?? null;
      const snapshot: SettlementSnapshot = {
        id: settlementId,
        ledgerId,
        fromUserId: input.fromUserId,
        toUserId: input.toUserId,
        amountPaise: input.amountPaise,
        paidOn: input.paidOn,
        note: input.note,
        utr,
        expenseId,
      };
      db.transaction((tx) => {
        tx.insert(settlements)
          .values({
            id: settlementId,
            ledgerId,
            fromUserId: input.fromUserId,
            toUserId: input.toUserId,
            amountPaise: input.amountPaise,
            paidOn: input.paidOn,
            note: input.note,
            utr,
            expenseId,
            recordedById: userId,
          })
          .run();
        tx.insert(activityLog)
          .values(
            activityRowValues({
              ledgerId,
              actorId: userId,
              entityType: 'settlement',
              entityId: settlementId,
              action: 'created',
              snapshot,
              changes: null,
            }),
          )
          .run();
      });

      return {
        status: 201,
        body: { id: settlementId },
        afterCommit: () =>
          dispatchNotification(notifySettlementCreated(db, { actorId: userId, snapshot })),
      };
    }),
  );

  router.put('/:ledgerId/settlements/:settlementId', async (req, res) => {
    const userId = getUserId(req);
    const ledgerId = getLedgerIdParam(req);
    const membership = requireLedgerMember(db, ledgerId, userId);
    const settlementId = getSettlementIdParam(req);
    const input = settlementInputSchema.parse(req.body);
    const before = loadSettlementSnapshot(db, ledgerId, settlementId);
    const actorIsParty = userId === before.fromUserId || userId === before.toUserId;
    if (membership.status !== 'active' && !actorIsParty) {
      throw new ApiError(403, 'Former members can only edit their own settlements');
    }
    if (
      membership.status !== 'active' &&
      userId !== input.fromUserId &&
      userId !== input.toUserId
    ) {
      throw new ApiError(403, 'Former members can only edit their own settlements');
    }
    assertLedgerMembers(db, ledgerId, [input.fromUserId, input.toUserId]);

    // Omitting expenseId on an edit keeps the existing link; explicit null unlinks.
    const expenseId = input.expenseId === undefined ? before.expenseId : input.expenseId;
    if (expenseId) {
      assertExpenseLink(
        db,
        ledgerId,
        {
          expenseId,
          fromUserId: input.fromUserId,
          toUserId: input.toUserId,
          amountPaise: input.amountPaise,
        },
        settlementId,
      );
    }

    const utr = input.utr ?? null;
    const afterValues = {
      fromUserId: input.fromUserId,
      toUserId: input.toUserId,
      amountPaise: input.amountPaise,
      paidOn: input.paidOn,
      note: input.note,
      utr,
      expenseId,
    };
    const changes = diffSettlement(before, afterValues);
    if (!changes) {
      res.json({ id: settlementId });
      return;
    }

    const snapshot: SettlementSnapshot = { id: settlementId, ledgerId, ...afterValues };
    db.transaction((tx) => {
      tx.update(settlements).set(afterValues).where(eq(settlements.id, settlementId)).run();
      tx.insert(activityLog)
        .values(
          activityRowValues({
            ledgerId,
            actorId: userId,
            entityType: 'settlement',
            entityId: settlementId,
            action: 'updated',
            snapshot,
            changes,
          }),
        )
        .run();
    });

    dispatchNotification(notifySettlementUpdated(db, { actorId: userId, before, after: snapshot }));
    res.json({ id: settlementId });
  });

  router.delete('/:ledgerId/settlements/:settlementId', async (req, res) => {
    const userId = getUserId(req);
    const ledgerId = getLedgerIdParam(req);
    const membership = requireLedgerMember(db, ledgerId, userId);
    const settlementId = getSettlementIdParam(req);
    const snapshot = loadSettlementSnapshot(db, ledgerId, settlementId);
    const actorIsParty = userId === snapshot.fromUserId || userId === snapshot.toUserId;
    if (membership.status !== 'active' && !actorIsParty) {
      throw new ApiError(403, 'Former members can only delete their own settlements');
    }

    const now = new Date();
    db.transaction((tx) => {
      tx.update(settlements).set({ deletedAt: now }).where(eq(settlements.id, settlementId)).run();
      tx.insert(activityLog)
        .values(
          activityRowValues({
            ledgerId,
            actorId: userId,
            entityType: 'settlement',
            entityId: settlementId,
            action: 'deleted',
            snapshot,
            changes: null,
          }),
        )
        .run();
    });

    dispatchNotification(notifySettlementDeleted(db, { actorId: userId, snapshot }));
    res.json({ id: settlementId });
  });

  router.get('/:ledgerId/settlements', async (req, res) => {
    const userId = getUserId(req);
    const ledgerId = getLedgerIdParam(req);
    requireLedgerMember(db, ledgerId, userId);
    const fromUsers = alias(users, 'settlement_from_users');
    const toUsers = alias(users, 'settlement_to_users');
    const rows = db
      .select({
        settlement: settlements,
        fromUserName: fromUsers.name,
        toUserName: toUsers.name,
      })
      .from(settlements)
      .innerJoin(fromUsers, eq(settlements.fromUserId, fromUsers.id))
      .innerJoin(toUsers, eq(settlements.toUserId, toUsers.id))
      .where(and(eq(settlements.ledgerId, ledgerId), isNull(settlements.deletedAt)))
      .orderBy(desc(settlements.paidOn), desc(settlements.createdAt))
      .all();
    res.json({
      settlements: rows.map(({ settlement, fromUserName, toUserName }) => ({
        ...settlement,
        fromUserName,
        toUserName,
      })),
    });
  });

  return router;
}
