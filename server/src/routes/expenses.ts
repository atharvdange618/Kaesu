import { and, desc, eq, isNull } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';

import { getUserId } from '../auth/auth.js';
import type { Db } from '../db/client.js';
import { expenseParticipants, expenses, users } from '../db/schema.js';
import { splitExpenseShares, validateExpenseShares } from '../../../shared/ledger.js';
import { EXPENSE_CATEGORIES } from '../lib/categories.js';
import { ApiError, asyncHandler } from '../lib/errors.js';
import { newId } from '../lib/ids.js';
import { amountPaiseSchema, dateStringSchema, userIdSchema } from '../lib/validate.js';
import {
  assertActiveMembers,
  getLedgerIdParam,
  requireActiveMember,
  requireLedgerMember,
} from '../services/ledger-access.js';

const exactParticipantSchema = z.object({
  userId: userIdSchema,
  sharePaise: amountPaiseSchema,
});

const createExpenseSchema = z
  .object({
    paidById: userIdSchema,
    participantIds: z.array(userIdSchema).min(1).max(64).optional(),
    participants: z.array(exactParticipantSchema).min(1).max(64).optional(),
    amountPaise: amountPaiseSchema,
    category: z.enum(EXPENSE_CATEGORIES),
    note: z.string().trim().max(280).default(''),
    happenedOn: dateStringSchema,
  })
  .refine((value) => (value.participantIds === undefined) !== (value.participants === undefined), {
    message: 'Send exactly one of participantIds or participants',
  });

export function createExpenseRouter(db: Db): Router {
  const router = Router();

  router.post(
    '/:ledgerId/expenses',
    asyncHandler(async (req, res) => {
      const userId = getUserId(req);
      const ledgerId = getLedgerIdParam(req);
      requireActiveMember(db, ledgerId, userId);
      const input = createExpenseSchema.parse(req.body);
      let participantIds: string[];
      let shares: ReadonlyMap<string, number>;
      if (input.participants) {
        const seen = new Set<string>();
        for (const participant of input.participants) {
          if (seen.has(participant.userId)) {
            throw ApiError.badRequest(`Duplicate participant ${participant.userId}`);
          }
          seen.add(participant.userId);
        }
        participantIds = input.participants.map((participant) => participant.userId);
        const shareMap = new Map(
          input.participants.map((participant) => [participant.userId, participant.sharePaise]),
        );
        try {
          shares = validateExpenseShares(input.amountPaise, participantIds, shareMap);
        } catch (error) {
          if (error instanceof RangeError) {
            throw ApiError.badRequest(error.message);
          }
          throw error;
        }
      } else if (input.participantIds) {
        participantIds = [...new Set(input.participantIds)];
        shares = splitExpenseShares(input.amountPaise, participantIds);
      } else {
        throw ApiError.badRequest('Send exactly one of participantIds or participants');
      }
      assertActiveMembers(db, ledgerId, [input.paidById, ...participantIds]);

      const expenseId = newId();
      const now = new Date();
      db.transaction((tx) => {
        tx.insert(expenses)
          .values({
            id: expenseId,
            ledgerId,
            paidById: input.paidById,
            amountPaise: input.amountPaise,
            category: input.category,
            note: input.note,
            happenedOn: input.happenedOn,
            createdById: userId,
            createdAt: now,
            updatedAt: now,
          })
          .run();
        participantIds.forEach((participantId, position) => {
          const sharePaise = shares.get(participantId);
          if (sharePaise === undefined) {
            throw new Error(`validated shares missing participant ${participantId}`);
          }
          tx.insert(expenseParticipants)
            .values({
              expenseId,
              userId: participantId,
              position,
              sharePaise,
            })
            .run();
        });
      });

      res.status(201).json({ id: expenseId });
    }),
  );

  router.get(
    '/:ledgerId/expenses',
    asyncHandler(async (req, res) => {
      const userId = getUserId(req);
      const ledgerId = getLedgerIdParam(req);
      requireLedgerMember(db, ledgerId, userId);

      const rows = db
        .select({ expense: expenses, paidByName: users.name })
        .from(expenses)
        .innerJoin(users, eq(expenses.paidById, users.id))
        .where(and(eq(expenses.ledgerId, ledgerId), isNull(expenses.deletedAt)))
        .orderBy(desc(expenses.happenedOn), desc(expenses.createdAt))
        .all();

      const participants = db
        .select({
          expenseId: expenseParticipants.expenseId,
          userId: expenseParticipants.userId,
          position: expenseParticipants.position,
          sharePaise: expenseParticipants.sharePaise,
        })
        .from(expenseParticipants)
        .innerJoin(expenses, eq(expenseParticipants.expenseId, expenses.id))
        .where(and(eq(expenses.ledgerId, ledgerId), isNull(expenses.deletedAt)))
        .orderBy(expenseParticipants.position)
        .all();

      const participantsByExpense = new Map<
        string,
        Array<{ userId: string; sharePaise: number }>
      >();
      for (const participant of participants) {
        const list = participantsByExpense.get(participant.expenseId) ?? [];
        list.push({ userId: participant.userId, sharePaise: participant.sharePaise });
        participantsByExpense.set(participant.expenseId, list);
      }

      res.json({
        expenses: rows.map(({ expense, paidByName }) => {
          const participantList = participantsByExpense.get(expense.id) ?? [];
          return {
            ...expense,
            paidByName,
            participantIds: participantList.map((participant) => participant.userId),
            participants: participantList,
          };
        }),
      });
    }),
  );

  return router;
}
