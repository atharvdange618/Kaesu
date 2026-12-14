import { and, desc, eq, isNull } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';

import { getUserId } from '../auth/auth.js';
import type { Db } from '../db/client.js';
import { expenseParticipants, expenses, users } from '../db/schema.js';
import { EXPENSE_CATEGORIES } from '../lib/categories.js';
import { asyncHandler } from '../lib/errors.js';
import { newId } from '../lib/ids.js';
import { amountPaiseSchema, dateStringSchema, userIdSchema } from '../lib/validate.js';
import {
  assertActiveMembers,
  getLedgerIdParam,
  requireActiveMember,
  requireLedgerMember,
} from '../services/ledger-access.js';

const createExpenseSchema = z.object({
  paidById: userIdSchema,
  participantIds: z.array(userIdSchema).min(1).max(64),
  amountPaise: amountPaiseSchema,
  category: z.enum(EXPENSE_CATEGORIES),
  note: z.string().trim().max(280).default(''),
  happenedOn: dateStringSchema,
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
      const participantIds = [...new Set(input.participantIds)];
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
          tx.insert(expenseParticipants)
            .values({ expenseId, userId: participantId, position })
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
        })
        .from(expenseParticipants)
        .innerJoin(expenses, eq(expenseParticipants.expenseId, expenses.id))
        .where(and(eq(expenses.ledgerId, ledgerId), isNull(expenses.deletedAt)))
        .orderBy(expenseParticipants.position)
        .all();

      const participantsByExpense = new Map<string, string[]>();
      for (const participant of participants) {
        const list = participantsByExpense.get(participant.expenseId) ?? [];
        list.push(participant.userId);
        participantsByExpense.set(participant.expenseId, list);
      }

      res.json({
        expenses: rows.map(({ expense, paidByName }) => ({
          ...expense,
          paidByName,
          participantIds: participantsByExpense.get(expense.id) ?? [],
        })),
      });
    }),
  );

  return router;
}
