import express, { type Express } from 'express';
import { eq } from 'drizzle-orm';

import { getUserId, requireAuth, type ClerkUserFetcher, type TokenVerifier } from './auth/auth.js';
import { z } from 'zod';
import type { Db } from './db/client.js';
import { ledgers, memberships } from './db/schema.js';
import { ApiError, errorHandler } from './lib/errors.js';
import { createActivityRouter } from './routes/activity.js';
import { createAuthRouter } from './routes/auth.js';
import { createBalanceRouter } from './routes/balances.js';
import { createExpenseRouter } from './routes/expenses.js';
import { createInviteRouter } from './routes/invites.js';
import { createLedgerRouter } from './routes/ledgers.js';
import { createPushRouter } from './routes/push.js';
import { createSettlementRouter } from './routes/settlements.js';
import { createTemplateRouter } from './routes/templates.js';
import { getLedgerBalances } from './services/balances.js';
import {
  accountAccessBlocked,
  previewAccountDeletion,
  requestAccountDeletion,
} from './services/account-deletion.js';

const accountDeletionInput = z.object({
  transfers: z.array(z.object({ ledgerId: z.string().min(1), successorId: z.string().min(1) })),
});

export interface AppDeps {
  db: Db;
  verifyToken: TokenVerifier;
  fetchClerkUser: ClerkUserFetcher;
}

export function createApp(deps: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  const authenticate = requireAuth(deps.verifyToken);
  app.get('/account-deletion', authenticate, (req, res) => {
    const userId = getUserId(req);
    if (accountAccessBlocked(deps.db, userId)) {
      res.json({ pending: true, ledgers: [], openBalances: [] });
      return;
    }
    const openBalances = deps.db
      .select({ id: ledgers.id, name: ledgers.name })
      .from(memberships)
      .innerJoin(ledgers, eq(ledgers.id, memberships.ledgerId))
      .where(eq(memberships.userId, userId))
      .all()
      .flatMap((ledger) => {
        const position = getLedgerBalances(deps.db, ledger.id).positions.find(
          (row) => row.userId === userId,
        );
        return position?.netPaise ? [{ ...ledger, netPaise: position.netPaise }] : [];
      });
    res.json({ pending: false, ledgers: previewAccountDeletion(deps.db, userId), openBalances });
  });
  app.post('/account-deletion', authenticate, (req, res) => {
    const userId = getUserId(req);
    if (!accountAccessBlocked(deps.db, userId)) {
      if (res.locals.recentlyVerified !== true) {
        throw new ApiError(403, 'Verify your identity again before deleting your account.');
      }
      requestAccountDeletion(deps.db, userId, accountDeletionInput.parse(req.body).transfers);
    }
    res.status(202).json({ pending: true });
  });

  const requireActiveAccount: express.RequestHandler = (req, _res, next) => {
    if (accountAccessBlocked(deps.db, getUserId(req))) {
      next(ApiError.unauthorized('This account is being deleted.'));
      return;
    }
    next();
  };
  const guards = [authenticate, requireActiveAccount];

  app.use('/auth', ...guards, createAuthRouter(deps.db, deps.fetchClerkUser));
  app.use('/ledgers', ...guards, createLedgerRouter(deps.db));
  app.use('/invites', ...guards, createInviteRouter(deps.db));
  app.use('/ledgers', ...guards, createExpenseRouter(deps.db));
  app.use('/ledgers', ...guards, createSettlementRouter(deps.db));
  app.use('/ledgers', ...guards, createBalanceRouter(deps.db));
  app.use('/ledgers', ...guards, createActivityRouter(deps.db));
  app.use('/ledgers', ...guards, createTemplateRouter(deps.db));
  app.use('/push-tokens', ...guards, createPushRouter(deps.db));

  app.use((_req, _res, next) => {
    next(ApiError.notFound());
  });
  app.use(errorHandler);

  return app;
}
