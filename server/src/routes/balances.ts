import { and, eq, isNull } from 'drizzle-orm';
import { Router } from 'express';

import {
  computeNetPositions,
  simplifyTransfers,
  type LedgerExpense,
  type LedgerSettlement,
} from '../../../shared/ledger.js';
import { getUserId } from '../auth/auth.js';
import type { Db } from '../db/client.js';
import { expenseParticipants, expenses, memberships, settlements, users } from '../db/schema.js';
import { asyncHandler } from '../lib/errors.js';
import { getLedgerIdParam, requireLedgerMember } from '../services/ledger-access.js';

export function createBalanceRouter(db: Db): Router {
  const router = Router();

  router.get(
    '/:ledgerId/balances',
    asyncHandler(async (req, res) => {
      const userId = getUserId(req);
      const ledgerId = getLedgerIdParam(req);
      requireLedgerMember(db, ledgerId, userId);

      const memberRows = db
        .select({ userId: users.id, name: users.name, status: memberships.status })
        .from(memberships)
        .innerJoin(users, eq(memberships.userId, users.id))
        .where(eq(memberships.ledgerId, ledgerId))
        .all();

      const expenseRows = db
        .select()
        .from(expenses)
        .where(and(eq(expenses.ledgerId, ledgerId), isNull(expenses.deletedAt)))
        .all();

      const participantRows = db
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

      const participantIdsByExpense = new Map<string, string[]>();
      for (const participant of participantRows) {
        const list = participantIdsByExpense.get(participant.expenseId) ?? [];
        list.push(participant.userId);
        participantIdsByExpense.set(participant.expenseId, list);
      }

      const ledgerExpenses: LedgerExpense[] = expenseRows.map((expense) => ({
        paidById: expense.paidById,
        participantIds: participantIdsByExpense.get(expense.id) ?? [],
        amountPaise: expense.amountPaise,
      }));

      const settlementRows = db
        .select()
        .from(settlements)
        .where(and(eq(settlements.ledgerId, ledgerId), isNull(settlements.deletedAt)))
        .all();
      const ledgerSettlements: LedgerSettlement[] = settlementRows.map((settlement) => ({
        fromUserId: settlement.fromUserId,
        toUserId: settlement.toUserId,
        amountPaise: settlement.amountPaise,
      }));

      const netPositions = computeNetPositions(ledgerExpenses, ledgerSettlements);
      const transfers = simplifyTransfers(netPositions);

      const positions = memberRows.map((member) => ({
        userId: member.userId,
        name: member.name,
        status: member.status,
        isFormer: member.status === 'former',
        netPaise: netPositions.get(member.userId) ?? 0,
      }));

      res.json({ positions, transfers });
    }),
  );

  return router;
}
