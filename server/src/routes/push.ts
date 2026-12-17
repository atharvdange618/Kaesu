import { and, eq } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';

import { getUserId } from '../auth/auth.js';
import type { Db } from '../db/client.js';
import { pushTokens } from '../db/schema.js';

const pushTokenSchema = z
  .string()
  .trim()
  .regex(/^(ExpoPushToken|ExponentPushToken)\[[A-Za-z0-9_-]+\]$/, 'not an Expo push token');

const tokenBodySchema = z.object({ token: pushTokenSchema });

export function createPushRouter(db: Db): Router {
  const router = Router();

  // The token is the primary key, so a re-registration moves the row to
  // whoever signed in last on that device (schema comment on push_tokens).
  router.post('/', (req, res) => {
    const userId = getUserId(req);
    const { token } = tokenBodySchema.parse(req.body);
    db.insert(pushTokens)
      .values({ token, userId })
      .onConflictDoUpdate({
        target: pushTokens.token,
        set: { userId, updatedAt: new Date() },
      })
      .run();
    res.json({ token });
  });

  // Called on sign-out so a signed-out phone stops receiving pushes. Only
  // the caller's own row goes: a token belongs to the current sign-in.
  router.delete('/', (req, res) => {
    const userId = getUserId(req);
    const { token } = tokenBodySchema.parse(req.body);
    db.delete(pushTokens)
      .where(and(eq(pushTokens.token, token), eq(pushTokens.userId, userId)))
      .run();
    res.json({ token });
  });

  return router;
}
