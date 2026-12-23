import { eq } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';

import { getUserId, type ClerkUserFetcher } from '../auth/auth.js';
import type { Db } from '../db/client.js';
import { users } from '../db/schema.js';
import { ApiError } from '../lib/errors.js';
import { accountAccessBlocked } from '../services/account-deletion.js';

const upiIdSchema = z.object({
  upiId: z
    .string()
    .trim()
    .min(3)
    .max(64)
    .regex(/^[A-Za-z0-9._-]{2,}@[A-Za-z]{2,}$/, 'Not a UPI ID like name@okbank'),
});

export function createAuthRouter(db: Db, fetchClerkUser: ClerkUserFetcher): Router {
  const router = Router();

  // Mirror the Clerk profile into our users table on first sign-in.
  router.post('/sync', async (req, res) => {
    const userId = getUserId(req);
    const profile = await fetchClerkUser(userId);
    if (accountAccessBlocked(db, userId)) {
      throw ApiError.unauthorized('This account is being deleted.');
    }
    const [user] = db
      .insert(users)
      .values({ id: userId, name: profile.name, email: profile.email })
      .onConflictDoUpdate({
        target: users.id,
        set: { name: profile.name, email: profile.email, updatedAt: new Date() },
      })
      .returning()
      .all();
    res.json({ user });
  });

  // Save the signed-in user's own UPI ID for settle intents (decision D-007).
  router.put('/upi-id', async (req, res) => {
    const userId = getUserId(req);
    const { upiId } = upiIdSchema.parse(req.body);
    const [user] = db
      .update(users)
      .set({ upiId, updatedAt: new Date() })
      .where(eq(users.id, userId))
      .returning()
      .all();
    if (!user) {
      throw ApiError.notFound('Sync your profile first');
    }
    res.json({ user });
  });

  return router;
}
