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
      for (const participant of participantRows) {
        const list = participantsByExpense.get(participant.expenseId) ?? [];
        list.push({ userId: participant.userId, sharePaise: participant.sharePaise });
        participantsByExpense.set(participant.expenseId, list);
      }

      const ledgerExpenses: LedgerExpense[] = expenseRows.map((expense) => {
        const participantList = participantsByExpense.get(expense.id) ?? [];
        return {
          paidById: expense.paidById,
          participantIds: participantList.map((participant) => participant.userId),
          amountPaise: expense.amountPaise,
          shares: new Map(
            participantList.map((participant) => [participant.userId, participant.sharePaise]),
          ),
        };
      });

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
