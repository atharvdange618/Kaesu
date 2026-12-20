import { and, desc, eq, isNull } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { Router } from 'express';
import { z } from 'zod';

import { getUserId } from '../auth/auth.js';
import type { Db } from '../db/client.js';
import { activityLog, settlements, users } from '../db/schema.js';
import { ApiError } from '../lib/errors.js';
import { idempotentRoute } from '../lib/idempotency.js';
import { newId } from '../lib/ids.js';
import { amountPaiseSchema, dateStringSchema, userIdSchema } from '../lib/validate.js';
import { activityRowValues, type SettlementSnapshot } from '../services/activity.js';
import { dispatchNotification, notifySettlementCreated } from '../services/notifications.js';
import {
  assertLedgerMembers,
  getLedgerIdParam,
  requireLedgerMember,
} from '../services/ledger-access.js';

const createSettlementSchema = z
  .object({
    fromUserId: userIdSchema,
    toUserId: userIdSchema,
    amountPaise: amountPaiseSchema,
    paidOn: dateStringSchema,
    note: z.string().trim().max(280).default(''),
    utr: z.string().trim().min(1).max(64).optional(),
  })
  .refine((value) => value.fromUserId !== value.toUserId, {
    message: 'fromUserId and toUserId must differ',
    path: ['toUserId'],
  });

export function createSettlementRouter(db: Db): Router {
  const router = Router();

  router.post(
    '/:ledgerId/settlements',
    idempotentRoute(db, (req) => {
      const userId = getUserId(req);
      const ledgerId = getLedgerIdParam(req);
      const input = createSettlementSchema.parse(req.body);

      // Any active member may record; a former member may only record their own payment.
      const actor = requireLedgerMember(db, ledgerId, userId);
      const actorIsParty = userId === input.fromUserId || userId === input.toUserId;
      if (actor.status !== 'active' && !actorIsParty) {
        throw new ApiError(403, 'Former members can only record their own settlements');
      }
      assertLedgerMembers(db, ledgerId, [input.fromUserId, input.toUserId]);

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
