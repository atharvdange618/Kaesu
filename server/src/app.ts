import express, { type Express } from 'express';

import { requireAuth, type ClerkUserFetcher, type TokenVerifier } from './auth/auth.js';
import type { Db } from './db/client.js';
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

  const auth = requireAuth(deps.verifyToken);

  app.use('/auth', auth, createAuthRouter(deps.db, deps.fetchClerkUser));
  app.use('/ledgers', auth, createLedgerRouter(deps.db));
  app.use('/invites', auth, createInviteRouter(deps.db));
  app.use('/ledgers', auth, createExpenseRouter(deps.db));
  app.use('/ledgers', auth, createSettlementRouter(deps.db));
  app.use('/ledgers', auth, createBalanceRouter(deps.db));
  app.use('/ledgers', auth, createActivityRouter(deps.db));
  app.use('/ledgers', auth, createTemplateRouter(deps.db));
  app.use('/push-tokens', auth, createPushRouter(deps.db));

  app.use((_req, _res, next) => {
    next(ApiError.notFound());
  });
  app.use(errorHandler);

  return app;
}
