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
export type TokenVerifier = (token: string) => Promise<string>;

export interface ClerkProfile {
  name: string;
  email: string;
}

export type ClerkUserFetcher = (userId: string) => Promise<ClerkProfile>;

export function createClerkTokenVerifier(secretKey: string): TokenVerifier {
  return async (token) => {
    const payload = await verifyToken(token, { secretKey });
    return payload.sub;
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
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const header = req.get('authorization') ?? '';
      const [scheme, token] = header.split(' ');
      if (scheme !== 'Bearer' || !token) {
        throw ApiError.unauthorized('Missing bearer token');
      }
      req.userId = await verifier(token);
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
