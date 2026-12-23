import { Router } from 'express';

import { getUserId } from '../auth/auth.js';
import type { Db } from '../db/client.js';
import { getLedgerBalances } from '../services/balances.js';
import { getLedgerIdParam, requireLedgerMember } from '../services/ledger-access.js';

export function createBalanceRouter(db: Db): Router {
  const router = Router();

  router.get('/:ledgerId/balances', (req, res) => {
    const userId = getUserId(req);
    const ledgerId = getLedgerIdParam(req);
    requireLedgerMember(db, ledgerId, userId);
    res.json(getLedgerBalances(db, ledgerId));
  });

  return router;
}
