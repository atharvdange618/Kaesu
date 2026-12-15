import {
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

import { EXPENSE_CATEGORIES } from '../lib/categories.js';

const timestampMs = (name: string) =>
  integer(name, { mode: 'timestamp_ms' })
    .notNull()
    .$defaultFn(() => new Date());

export const users = sqliteTable('users', {
  id: text('id').primaryKey(), // Clerk user id
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  upiId: text('upi_id'),
  createdAt: timestampMs('created_at'),
  updatedAt: timestampMs('updated_at'),
});

export const ledgers = sqliteTable('ledgers', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  createdById: text('created_by_id')
    .notNull()
    .references(() => users.id),
  createdAt: timestampMs('created_at'),
  updatedAt: timestampMs('updated_at'),
});

export const memberships = sqliteTable(
  'memberships',
  {
    ledgerId: text('ledger_id')
      .notNull()
      .references(() => ledgers.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    status: text('status', { enum: ['active', 'former'] })
      .notNull()
      .default('active'),
    joinedAt: timestampMs('joined_at'),
    leftAt: integer('left_at', { mode: 'timestamp_ms' }),
  },
  (table) => [
    primaryKey({ columns: [table.ledgerId, table.userId] }),
    index('memberships_user_idx').on(table.userId),
    check('memberships_status_check', sql`${table.status} in ('active', 'former')`),
  ],
);

export const invites = sqliteTable(
  'invites',
  {
    id: text('id').primaryKey(),
    ledgerId: text('ledger_id')
      .notNull()
      .references(() => ledgers.id, { onDelete: 'cascade' }),
    code: text('code').notNull().unique(),
    createdById: text('created_by_id')
      .notNull()
      .references(() => users.id),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }),
    revokedAt: integer('revoked_at', { mode: 'timestamp_ms' }),
    createdAt: timestampMs('created_at'),
  },
  (table) => [index('invites_ledger_idx').on(table.ledgerId)],
);

const categoryList = EXPENSE_CATEGORIES.map((category) => `'${category}'`).join(', ');

export const expenses = sqliteTable(
  'expenses',
  {
    id: text('id').primaryKey(),
    ledgerId: text('ledger_id')
      .notNull()
      .references(() => ledgers.id, { onDelete: 'cascade' }),
    paidById: text('paid_by_id')
      .notNull()
      .references(() => users.id),
    amountPaise: integer('amount_paise').notNull(),
    category: text('category', { enum: EXPENSE_CATEGORIES }).notNull(),
    note: text('note').notNull().default(''),
    happenedOn: text('happened_on').notNull(), // YYYY-MM-DD, decision D-011
    createdById: text('created_by_id')
      .notNull()
      .references(() => users.id),
    createdAt: timestampMs('created_at'),
    updatedAt: timestampMs('updated_at'),
    deletedAt: integer('deleted_at', { mode: 'timestamp_ms' }),
  },
  (table) => [
    index('expenses_ledger_idx').on(table.ledgerId, table.happenedOn),
    check('expenses_amount_check', sql`${table.amountPaise} > 0`),
    check('expenses_category_check', sql`${table.category} in (${sql.raw(categoryList)})`),
  ],
);

export const expenseParticipants = sqliteTable(
  'expense_participants',
  {
    expenseId: text('expense_id')
      .notNull()
      .references(() => expenses.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    position: integer('position').notNull(),
    sharePaise: integer('share_paise').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.expenseId, table.userId] }),
    index('expense_participants_user_idx').on(table.userId),
    check('expense_participants_share_check', sql`${table.sharePaise} > 0`),
  ],
);

export const settlements = sqliteTable(
  'settlements',
  {
    id: text('id').primaryKey(),
    ledgerId: text('ledger_id')
      .notNull()
      .references(() => ledgers.id, { onDelete: 'cascade' }),
    fromUserId: text('from_user_id')
      .notNull()
      .references(() => users.id),
    toUserId: text('to_user_id')
      .notNull()
      .references(() => users.id),
    amountPaise: integer('amount_paise').notNull(),
    paidOn: text('paid_on').notNull(), // YYYY-MM-DD, decision D-005
    note: text('note').notNull().default(''),
    utr: text('utr'),
    recordedById: text('recorded_by_id')
      .notNull()
      .references(() => users.id),
    createdAt: timestampMs('created_at'),
    deletedAt: integer('deleted_at', { mode: 'timestamp_ms' }),
  },
  (table) => [
    index('settlements_ledger_idx').on(table.ledgerId, table.paidOn),
    check('settlements_amount_check', sql`${table.amountPaise} > 0`),
    check('settlements_parties_check', sql`${table.fromUserId} <> ${table.toUserId}`),
  ],
);
