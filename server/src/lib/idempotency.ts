import { createHash } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { Request, RequestHandler } from 'express';

import { getUserId } from '../auth/auth.js';
import type { Db } from '../db/client.js';
import { idempotencyKeys } from '../db/schema.js';
import { ApiError } from './errors.js';

interface MutationResult {
  status: number;
  body: unknown;
  afterCommit?: () => void;
}

/** Synchronous SQLite mutations and their replay records commit together. */
export function idempotentRoute(db: Db, mutate: (req: Request) => MutationResult): RequestHandler {
  return (req, res) => {
    const key = req.get('idempotency-key');
    if (key !== undefined && (!key.trim() || key.length > 128)) {
      throw ApiError.badRequest('Invalid Idempotency-Key.');
    }
    const userId = getUserId(req);
    const path = req.originalUrl.split('?')[0] ?? req.path;
    const requestHash = createHash('sha256')
      .update(JSON.stringify(req.body ?? null))
      .digest('hex');

    const result = db.transaction(
      (): MutationResult => {
        if (key) {
          const stored = db
            .select()
            .from(idempotencyKeys)
            .where(and(eq(idempotencyKeys.userId, userId), eq(idempotencyKeys.key, key)))
            .get();
          if (stored) {
            if (
              stored.method !== req.method ||
              stored.path !== path ||
              stored.requestHash !== requestHash
            ) {
              throw ApiError.conflict(
                'This Idempotency-Key was already used for a different request.',
              );
            }
            return { status: stored.status, body: JSON.parse(stored.responseJson) as unknown };
          }
        }

        const created = mutate(req);
        if (key) {
          db.insert(idempotencyKeys)
            .values({
              userId,
              key,
              method: req.method,
              path,
              requestHash,
              status: created.status,
              responseJson: JSON.stringify(created.body ?? null),
            })
            .run();
        }
        return created;
      },
      { behavior: 'immediate' },
    );

    result.afterCommit?.();
    res.status(result.status).json(result.body);
  };
}
