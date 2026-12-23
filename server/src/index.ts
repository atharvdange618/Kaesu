import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { z } from 'zod';

import {
  createClerkTokenVerifier,
  createClerkUserDeleter,
  createClerkUserFetcher,
} from './auth/auth.js';
import { createApp } from './app.js';
import { openDatabase } from './db/client.js';
import { startTemplateScheduler } from './services/recurring.js';
import { startAccountDeletionWorker } from './services/account-deletion.js';

try {
  process.loadEnvFile(join(process.cwd(), '..', '.env'));
} catch {
  // No local .env file. Production injects real environment variables.
}

const envSchema = z.object({
  CLERK_SECRET_KEY: z.string().min(1),
  DATABASE_PATH: z.string().min(1).optional(),
  PORT: z.coerce.number().int().positive().default(3001),
});

const env = envSchema.parse(process.env);
const databasePath = env.DATABASE_PATH ?? join(process.cwd(), 'data', 'kaesu.db');

const { db } = openDatabase(databasePath);

const here = dirname(fileURLToPath(import.meta.url));
const migrationsFolder = join(here, 'db', 'migrations');
if (existsSync(migrationsFolder)) {
  migrate(db, { migrationsFolder });
}

const app = createApp({
  db,
  verifyToken: createClerkTokenVerifier(env.CLERK_SECRET_KEY),
  fetchClerkUser: createClerkUserFetcher(env.CLERK_SECRET_KEY),
});

app.listen(env.PORT, () => {
  console.log(`kaesu-server listening on port ${env.PORT}`);
});

startTemplateScheduler(db);
startAccountDeletionWorker(db, createClerkUserDeleter(env.CLERK_SECRET_KEY));
