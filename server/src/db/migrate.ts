import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { migrate } from 'drizzle-orm/better-sqlite3/migrator';

import { openDatabase } from './client.js';

const migrationsFolder = join(dirname(fileURLToPath(import.meta.url)), 'migrations');
const databasePath = process.env.DATABASE_PATH ?? './data/kaesu.db';

const { sqlite, db } = openDatabase(databasePath);
migrate(db, { migrationsFolder });
sqlite.close();
console.log(`Migrated ${databasePath}`);
