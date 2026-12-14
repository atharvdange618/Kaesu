import { Router } from 'express';

import { getUserId, type ClerkUserFetcher } from '../auth/auth.js';
import type { Db } from '../db/client.js';
import { users } from '../db/schema.js';
import { asyncHandler } from '../lib/errors.js';

export function createAuthRouter(db: Db, fetchClerkUser: ClerkUserFetcher): Router {
  const router = Router();

  // Mirror the Clerk profile into our users table on first sign-in.
  router.post(
    '/sync',
    asyncHandler(async (req, res) => {
      const userId = getUserId(req);
      const profile = await fetchClerkUser(userId);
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
    }),
  );

  return router;
}
