import { createClerkClient, verifyToken } from '@clerk/backend';
import type { NextFunction, Request, Response } from 'express';

import { ApiError } from '../lib/errors.js';

declare global {
  namespace Express {
    interface Request {
      userId?: string;
    }
  }
}

/** Returns the Clerk user id for a valid bearer token, throws otherwise. */
export type TokenVerifier = (
  token: string,
) => Promise<string | { userId: string; recentlyVerified: boolean }>;

export interface ClerkProfile {
  name: string;
  email: string;
}

export type ClerkUserFetcher = (userId: string) => Promise<ClerkProfile>;

export function createClerkTokenVerifier(secretKey: string): TokenVerifier {
  return async (token) => {
    const payload = await verifyToken(token, { secretKey });
    const factorAge = payload.fva?.[0];
    return {
      userId: payload.sub,
      recentlyVerified: typeof factorAge === 'number' && factorAge >= 0 && factorAge <= 5,
    };
  };
}

export function createClerkUserDeleter(secretKey: string): (userId: string) => Promise<void> {
  const client = createClerkClient({ secretKey });
  return async (userId) => {
    try {
      await client.users.deleteUser(userId);
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'status' in error &&
        error.status === 404
      ) {
        return;
      }
      throw error;
    }
  };
}

export function createClerkUserFetcher(secretKey: string): ClerkUserFetcher {
  const client = createClerkClient({ secretKey });
  return async (userId) => {
    const user = await client.users.getUser(userId);
    const primary =
      user.emailAddresses.find((entry) => entry.id === user.primaryEmailAddressId) ??
      user.emailAddresses[0];
    if (!primary) {
      throw new ApiError(400, 'Clerk user has no email address');
    }
    const nameParts = [user.firstName, user.lastName].filter(
      (part) => part !== null && part !== '',
    );
    const name = nameParts.length > 0 ? nameParts.join(' ') : primary.emailAddress.split('@')[0];
    return { name: name ?? primary.emailAddress, email: primary.emailAddress };
  };
}

export function requireAuth(verifier: TokenVerifier) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const header = req.get('authorization') ?? '';
      const [scheme, token] = header.split(' ');
      if (scheme !== 'Bearer' || !token) {
        throw ApiError.unauthorized('Missing bearer token');
      }
      const verified = await verifier(token);
      req.userId = typeof verified === 'string' ? verified : verified.userId;
      res.locals.recentlyVerified = typeof verified !== 'string' && verified.recentlyVerified;
      next();
    } catch {
      next(ApiError.unauthorized());
    }
  };
}

export function getUserId(req: Request): string {
  if (!req.userId) {
    throw ApiError.unauthorized();
  }
  return req.userId;
}
