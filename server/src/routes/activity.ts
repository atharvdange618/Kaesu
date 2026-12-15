import { desc, eq } from 'drizzle-orm';
import { Router } from 'express';

import { getUserId } from '../auth/auth.js';
import type { Db } from '../db/client.js';
import { activityLog, users } from '../db/schema.js';
import { asyncHandler } from '../lib/errors.js';
import {
  parseActivityJson,
  type ActivityChanges,
  type ExpenseSnapshot,
  type SettlementSnapshot,
} from '../services/activity.js';
import { getLedgerIdParam, requireLedgerMember } from '../services/ledger-access.js';

export function createActivityRouter(db: Db): Router {
  const router = Router();

  router.get(
    '/:ledgerId/activity',
    asyncHandler(async (req, res) => {
      const userId = getUserId(req);
      const ledgerId = getLedgerIdParam(req);
      requireLedgerMember(db, ledgerId, userId);

      const rows = db
        .select({ entry: activityLog, actorName: users.name })
        .from(activityLog)
        .innerJoin(users, eq(activityLog.actorId, users.id))
        .where(eq(activityLog.ledgerId, ledgerId))
        .orderBy(desc(activityLog.createdAt))
        .all();

      res.json({
        activity: rows.map(({ entry, actorName }) => ({
          id: entry.id,
          ledgerId: entry.ledgerId,
          actorId: entry.actorId,
          actorName,
          entityType: entry.entityType,
          entityId: entry.entityId,
          action: entry.action,
          snapshot: parseActivityJson<ExpenseSnapshot | SettlementSnapshot>(entry.snapshotJson),
          changes: parseActivityJson<ActivityChanges>(entry.changesJson),
          createdAt: entry.createdAt,
        })),
      });
    }),
  );

  return router;
}
