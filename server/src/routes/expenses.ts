import { and, desc, eq, isNull } from 'drizzle-orm';
import { Router, type Request } from 'express';
import { z } from 'zod';

import { getUserId } from '../auth/auth.js';
import type { Db } from '../db/client.js';
import {
  activityLog,
  expenseParticipants,
  expenses,
  settlements,
  templateParticipants,
  templateRuns,
  templates,
  users,
} from '../db/schema.js';
import { splitExpenseShares, validateExpenseShares } from '../../../shared/ledger.js';
import { EXPENSE_CATEGORIES } from '../lib/categories.js';
import { ApiError } from '../lib/errors.js';
import { idempotentRoute } from '../lib/idempotency.js';
import { newId } from '../lib/ids.js';
import { amountPaiseSchema, dateStringSchema, userIdSchema } from '../lib/validate.js';
import {
  activityRowValues,
  buildExpenseSnapshot,
  diffExpense,
  getUserName,
  type ExpenseSnapshot,
} from '../services/activity.js';
import {
  assertActiveMembers,
  assertEditableMembers,
  getLedgerIdParam,
  requireActiveMember,
  requireLedgerMember,
} from '../services/ledger-access.js';
import {
  dispatchNotification,
  notifyExpenseCreated,
  notifyExpenseDeleted,
  notifyExpenseUpdated,
} from '../services/notifications.js';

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
    /** Creates a fixed monthly template from this expense when present. */
    recurring: z.object({ dueDay: z.number().int().min(1).max(28) }).optional(),
  })
  .refine((value) => (value.participantIds === undefined) !== (value.participants === undefined), {
    message: 'Send exactly one of participantIds or participants',
  });

type ExpenseInput = z.infer<typeof createExpenseSchema>;

function resolveShares(input: ExpenseInput): {
  participantIds: string[];
  shares: ReadonlyMap<string, number>;
} {
  if (input.participants) {
    const seen = new Set<string>();
    for (const participant of input.participants) {
      if (seen.has(participant.userId)) {
        throw ApiError.badRequest(`Duplicate participant ${participant.userId}`);
      }
      seen.add(participant.userId);
    }
    const participantIds = input.participants.map((participant) => participant.userId);
    const shareMap = new Map(
      input.participants.map((participant) => [participant.userId, participant.sharePaise]),
    );
    try {
      return {
        participantIds,
        shares: validateExpenseShares(input.amountPaise, participantIds, shareMap),
      };
    } catch (error) {
      if (error instanceof RangeError) {
        throw ApiError.badRequest(error.message);
      }
      throw error;
    }
  }
  if (input.participantIds) {
    const participantIds = [...new Set(input.participantIds)];
    return { participantIds, shares: splitExpenseShares(input.amountPaise, participantIds) };
  }
  throw ApiError.badRequest('Send exactly one of participantIds or participants');
}

function snapshotParticipants(
  participantIds: readonly string[],
  shares: ReadonlyMap<string, number>,
): Array<{ userId: string; sharePaise: number }> {
  return participantIds.map((userId) => {
    const sharePaise = shares.get(userId);
    if (sharePaise === undefined) {
      throw new Error(`validated shares missing participant ${userId}`);
    }
    return { userId, sharePaise };
  });
}

function loadExpenseSnapshot(db: Db, ledgerId: string, expenseId: string): ExpenseSnapshot {
  const [expense] = db
    .select()
    .from(expenses)
    .where(
      and(eq(expenses.id, expenseId), eq(expenses.ledgerId, ledgerId), isNull(expenses.deletedAt)),
    )
    .limit(1)
    .all();
  if (!expense) {
    throw ApiError.notFound('Expense not found');
  }
  const participants = db
    .select({
      userId: expenseParticipants.userId,
      sharePaise: expenseParticipants.sharePaise,
    })
    .from(expenseParticipants)
    .where(eq(expenseParticipants.expenseId, expenseId))
    .orderBy(expenseParticipants.position)
    .all();
  return buildExpenseSnapshot({
    id: expense.id,
    ledgerId: expense.ledgerId,
    paidById: expense.paidById,
    paidByName: getUserName(db, expense.paidById),
    amountPaise: expense.amountPaise,
    category: expense.category,
    note: expense.note,
    happenedOn: expense.happenedOn,
    participants,
  });
}

/**
 * Linked settlement payments pin the payer and each paid participant share
 * (D-028). Edits that would break an existing link are rejected until those
 * payments are removed.
 */
function assertExpenseEditKeepsLinks(
  db: Db,
  expenseId: string,
  after: {
    paidById: string;
    participants: readonly { userId: string; sharePaise: number }[];
  },
): void {
  const linked = db
    .select({ fromUserId: settlements.fromUserId, amountPaise: settlements.amountPaise })
    .from(settlements)
    .where(and(eq(settlements.expenseId, expenseId), isNull(settlements.deletedAt)))
    .all();
  if (linked.length === 0) {
    return;
  }
  const paidByUser = new Map<string, number>();
  for (const payment of linked) {
    paidByUser.set(
      payment.fromUserId,
      (paidByUser.get(payment.fromUserId) ?? 0) + payment.amountPaise,
    );
  }
  const [expense] = db
    .select({ paidById: expenses.paidById })
    .from(expenses)
    .where(eq(expenses.id, expenseId))
    .limit(1)
    .all();
  if (expense && after.paidById !== expense.paidById) {
    throw ApiError.badRequest(
      'This expense has linked payments. Keep the same payer or delete those payments first.',
    );
  }
  const shareByUser = new Map(
    after.participants.map((participant) => [participant.userId, participant.sharePaise]),
  );
  for (const [userId, paidPaise] of paidByUser) {
    const sharePaise = shareByUser.get(userId);
    if (sharePaise === undefined) {
      throw ApiError.badRequest(
        'Someone has already paid their share of this expense, so they must stay on it. Delete those payments first to remove them.',
      );
    }
    if (sharePaise < paidPaise) {
      throw ApiError.badRequest(
        'A share cannot drop below what has already been paid toward this expense. Delete those payments first to lower it.',
      );
    }
  }
}

function getExpenseIdParam(req: Request): string {
  const value = req.params.expenseId;
  if (typeof value !== 'string' || value.length === 0) {
    throw ApiError.notFound('Expense not found');
  }
  return value;
}

export function createExpenseRouter(db: Db): Router {
  const router = Router();

  router.post(
    '/:ledgerId/expenses',
    idempotentRoute(db, (req) => {
      const userId = getUserId(req);
      const ledgerId = getLedgerIdParam(req);
      requireActiveMember(db, ledgerId, userId);
      const input = createExpenseSchema.parse(req.body);
      const { participantIds, shares } = resolveShares(input);
      assertActiveMembers(db, ledgerId, [input.paidById, ...participantIds]);

      const expenseId = newId();
      const now = new Date();
      const participants = snapshotParticipants(participantIds, shares);
      const recurringTemplateId = input.recurring ? newId() : null;
      const snapshot = buildExpenseSnapshot({
        id: expenseId,
        ledgerId,
        paidById: input.paidById,
        paidByName: getUserName(db, input.paidById),
        amountPaise: input.amountPaise,
        category: input.category,
        note: input.note,
        happenedOn: input.happenedOn,
        participants,
      });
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
        participants.forEach((participant, position) => {
          tx.insert(expenseParticipants)
            .values({
              expenseId,
              userId: participant.userId,
              position,
              sharePaise: participant.sharePaise,
            })
            .run();
        });
        tx.insert(activityLog)
          .values(
            activityRowValues({
              ledgerId,
              actorId: userId,
              entityType: 'expense',
              entityId: expenseId,
              action: 'created',
              snapshot,
              changes: null,
            }),
          )
          .run();
        if (input.recurring && recurringTemplateId) {
          tx.insert(templates)
            .values({
              id: recurringTemplateId,
              ledgerId,
              mode: 'fixed',
              dueDay: input.recurring.dueDay,
              amountPaise: input.amountPaise,
              splitMode: input.participants ? 'exact' : 'equal',
              paidById: input.paidById,
              category: input.category,
              note: input.note,
              createdById: userId,
              createdAt: now,
              updatedAt: now,
            })
            .run();
          participants.forEach((participant, position) => {
            tx.insert(templateParticipants)
              .values({
                templateId: recurringTemplateId,
                userId: participant.userId,
                position,
                sharePaise: participant.sharePaise,
              })
              .run();
          });
          // This month's bill is the expense just logged, so the auto-log
          // scheduler must skip this month's due date (D-017).
          tx.insert(templateRuns)
            .values({
              templateId: recurringTemplateId,
              dueDate: `${input.happenedOn.slice(0, 7)}-${String(input.recurring.dueDay).padStart(2, '0')}`,
              expenseId,
              loggedAt: now,
            })
            .run();
        }
      });

      return {
        status: 201,
        body: { id: expenseId },
        afterCommit: () =>
          dispatchNotification(notifyExpenseCreated(db, { actorId: userId, snapshot })),
      };
    }),
  );

  router.put('/:ledgerId/expenses/:expenseId', async (req, res) => {
    const userId = getUserId(req);
    const ledgerId = getLedgerIdParam(req);
    requireActiveMember(db, ledgerId, userId);
    const expenseId = getExpenseIdParam(req);
    const input = createExpenseSchema.parse(req.body);
    if (input.recurring) {
      throw ApiError.badRequest('Recurring can only be set when creating an expense');
    }
    const before = loadExpenseSnapshot(db, ledgerId, expenseId);
    const { participantIds, shares } = resolveShares(input);
    assertEditableMembers(
      db,
      ledgerId,
      [input.paidById, ...participantIds],
      [before.paidById, ...before.participants.map((participant) => participant.userId)],
    );

    const participants = snapshotParticipants(participantIds, shares);
    assertExpenseEditKeepsLinks(db, expenseId, {
      paidById: input.paidById,
      participants,
    });
    const afterValues = {
      paidById: input.paidById,
      amountPaise: input.amountPaise,
      category: input.category,
      note: input.note,
      happenedOn: input.happenedOn,
      participants,
    };
    const changes = diffExpense(before, afterValues);
    if (!changes) {
      res.json({ id: expenseId });
      return;
    }

    const now = new Date();
    const snapshot = buildExpenseSnapshot({
      id: expenseId,
      ledgerId,
      paidByName: getUserName(db, input.paidById),
      ...afterValues,
    });
    db.transaction((tx) => {
      tx.update(expenses)
        .set({
          paidById: input.paidById,
          amountPaise: input.amountPaise,
          category: input.category,
          note: input.note,
          happenedOn: input.happenedOn,
          updatedAt: now,
        })
        .where(eq(expenses.id, expenseId))
        .run();
      tx.delete(expenseParticipants).where(eq(expenseParticipants.expenseId, expenseId)).run();
      participants.forEach((participant, position) => {
        tx.insert(expenseParticipants)
          .values({
            expenseId,
            userId: participant.userId,
            position,
            sharePaise: participant.sharePaise,
          })
          .run();
      });
      tx.insert(activityLog)
        .values(
          activityRowValues({
            ledgerId,
            actorId: userId,
            entityType: 'expense',
            entityId: expenseId,
            action: 'updated',
            snapshot,
            changes,
          }),
        )
        .run();
    });

    dispatchNotification(notifyExpenseUpdated(db, { actorId: userId, before, after: snapshot }));
    res.json({ id: expenseId });
  });

  router.delete('/:ledgerId/expenses/:expenseId', async (req, res) => {
    const userId = getUserId(req);
    const ledgerId = getLedgerIdParam(req);
    requireActiveMember(db, ledgerId, userId);
    const expenseId = getExpenseIdParam(req);
    const snapshot = loadExpenseSnapshot(db, ledgerId, expenseId);

    const now = new Date();
    db.transaction((tx) => {
      tx.update(expenses)
        .set({ deletedAt: now, updatedAt: now })
        .where(eq(expenses.id, expenseId))
        .run();
      tx.insert(activityLog)
        .values(
          activityRowValues({
            ledgerId,
            actorId: userId,
            entityType: 'expense',
            entityId: expenseId,
            action: 'deleted',
            snapshot,
            changes: null,
          }),
        )
        .run();
    });

    dispatchNotification(notifyExpenseDeleted(db, { actorId: userId, snapshot }));
    res.json({ id: expenseId });
  });

  router.post(
    '/:ledgerId/expenses/:expenseId/restore',
    idempotentRoute(db, (req) => {
      const userId = getUserId(req);
      const ledgerId = getLedgerIdParam(req);
      requireActiveMember(db, ledgerId, userId);
      const expenseId = getExpenseIdParam(req);

      const [expense] = db
        .select()
        .from(expenses)
        .where(and(eq(expenses.id, expenseId), eq(expenses.ledgerId, ledgerId)))
        .limit(1)
        .all();
      if (!expense) {
        throw ApiError.notFound('Expense not found');
      }
      if (expense.deletedAt === null) {
        return { status: 200, body: { id: expenseId } };
      }

      const participants = db
        .select({
          userId: expenseParticipants.userId,
          sharePaise: expenseParticipants.sharePaise,
        })
        .from(expenseParticipants)
        .where(eq(expenseParticipants.expenseId, expenseId))
        .orderBy(expenseParticipants.position)
        .all();
      const snapshot = buildExpenseSnapshot({
        id: expense.id,
        ledgerId: expense.ledgerId,
        paidById: expense.paidById,
        paidByName: getUserName(db, expense.paidById),
        amountPaise: expense.amountPaise,
        category: expense.category,
        note: expense.note,
        happenedOn: expense.happenedOn,
        participants,
      });

      const now = new Date();
      db.transaction((tx) => {
        tx.update(expenses)
          .set({ deletedAt: null, updatedAt: now })
          .where(eq(expenses.id, expenseId))
          .run();
        tx.insert(activityLog)
          .values(
            activityRowValues({
              ledgerId,
              actorId: userId,
              entityType: 'expense',
              entityId: expenseId,
              action: 'created',
              snapshot,
              changes: null,
            }),
          )
          .run();
      });

      return { status: 200, body: { id: expenseId } };
    }),
  );

  router.get('/:ledgerId/expenses', async (req, res) => {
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

    const participantsByExpense = new Map<string, Array<{ userId: string; sharePaise: number }>>();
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
  });

  return router;
}
