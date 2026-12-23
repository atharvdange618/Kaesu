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

export const accountDeletions = sqliteTable('account_deletions', {
  tokenSubjectHash: text('token_subject_hash').primaryKey(),
  clerkUserId: text('clerk_user_id'),
  blockedUntil: integer('blocked_until', { mode: 'timestamp_ms' }).notNull(),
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
    /** When set, this payment covers that expense's share for `fromUserId` (D-028). */
    expenseId: text('expense_id').references(() => expenses.id, { onDelete: 'set null' }),
    recordedById: text('recorded_by_id')
      .notNull()
      .references(() => users.id),
    createdAt: timestampMs('created_at'),
    deletedAt: integer('deleted_at', { mode: 'timestamp_ms' }),
  },
  (table) => [
    index('settlements_ledger_idx').on(table.ledgerId, table.paidOn),
    index('settlements_expense_idx').on(table.expenseId),
    check('settlements_amount_check', sql`${table.amountPaise} > 0`),
    check('settlements_parties_check', sql`${table.fromUserId} <> ${table.toUserId}`),
  ],
);

/**
 * Monthly recurring templates (decisions D-004, D-017). Fixed templates
 * auto-log on their due day through `templateRuns`; variable templates remind
 * the payer to enter the amount. `amountPaise` is required for fixed and
 * null for variable. `splitMode` remembers whether shares were computed
 * (equal) or entered (exact) so an amount edit recomputes or revalidates
 * them (D-022 consequence).
 */
export const templates = sqliteTable(
  'templates',
  {
    id: text('id').primaryKey(),
    ledgerId: text('ledger_id')
      .notNull()
      .references(() => ledgers.id, { onDelete: 'cascade' }),
    mode: text('mode', { enum: ['fixed', 'variable'] }).notNull(),
    dueDay: integer('due_day').notNull(),
    amountPaise: integer('amount_paise'),
    splitMode: text('split_mode', { enum: ['equal', 'exact'] })
      .notNull()
      .default('equal'),
    paidById: text('paid_by_id')
      .notNull()
      .references(() => users.id),
    category: text('category', { enum: EXPENSE_CATEGORIES }).notNull(),
    note: text('note').notNull().default(''),
    paused: integer('paused', { mode: 'boolean' }).notNull().default(false),
    createdById: text('created_by_id')
      .notNull()
      .references(() => users.id),
    createdAt: timestampMs('created_at'),
    updatedAt: timestampMs('updated_at'),
  },
  (table) => [
    index('templates_ledger_idx').on(table.ledgerId),
    check('templates_mode_check', sql`${table.mode} in ('fixed', 'variable')`),
    check('templates_due_day_check', sql`${table.dueDay} between 1 and 28`),
    check(
      'templates_amount_check',
      sql`(${table.mode} = 'fixed' and ${table.amountPaise} > 0) or (${table.mode} = 'variable' and ${table.amountPaise} is null)`,
    ),
    check('templates_split_mode_check', sql`${table.splitMode} in ('equal', 'exact')`),
    check('templates_category_check', sql`${table.category} in (${sql.raw(categoryList)})`),
  ],
);

/**
 * Pinned participant list per template. `sharePaise` is null while the
 * template is variable (shares depend on the amount the payer enters) and
 * set for fixed templates: computed for equal, entered and sum-validated
 * for exact. The sum-equals-amount invariant lives in code and tests,
 * same as expenses.
 */
export const templateParticipants = sqliteTable(
  'template_participants',
  {
    templateId: text('template_id')
      .notNull()
      .references(() => templates.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    position: integer('position').notNull(),
    sharePaise: integer('share_paise'),
  },
  (table) => [
    primaryKey({ columns: [table.templateId, table.userId] }),
    index('template_participants_user_idx').on(table.userId),
    check(
      'template_participants_share_check',
      sql`${table.sharePaise} is null or ${table.sharePaise} > 0`,
    ),
  ],
);

/**
 * One row per auto-logged occurrence. The primary key on template plus due
 * date is the idempotency guarantee D-017 asks for: a repeated cron run in
 * the same month fails the insert instead of logging a second expense.
 */
export const templateRuns = sqliteTable(
  'template_runs',
  {
    templateId: text('template_id')
      .notNull()
      .references(() => templates.id, { onDelete: 'cascade' }),
    dueDate: text('due_date').notNull(), // YYYY-MM-DD, decision D-011
    expenseId: text('expense_id')
      .notNull()
      .references(() => expenses.id),
    loggedAt: timestampMs('logged_at'),
  },
  (table) => [
    primaryKey({ columns: [table.templateId, table.dueDate] }),
    index('template_runs_expense_idx').on(table.expenseId),
  ],
);

/**
 * One row per delivered due-day reminder (decisions D-017, D-020). The
 * primary key on template plus due date is what stops the hourly scheduler
 * from sending the same reminder twice, matching `template_runs` for fixed
 * auto-logs. A failed send inserts nothing, so the next tick retries.
 */
export const templateReminders = sqliteTable(
  'template_reminders',
  {
    templateId: text('template_id')
      .notNull()
      .references(() => templates.id, { onDelete: 'cascade' }),
    dueDate: text('due_date').notNull(), // YYYY-MM-DD, decision D-011
    sentAt: timestampMs('sent_at'),
  },
  (table) => [primaryKey({ columns: [table.templateId, table.dueDate] })],
);

/**
 * Append-only audit feed (decision D-006). Rows are never updated or deleted
 * through the API. `snapshotJson` holds the full entry after the change (the
 * full removed entry for deletes); `changesJson` holds old-to-new per field
 * for updates and is null otherwise.
 */
export const activityLog = sqliteTable(
  'activity_log',
  {
    id: text('id').primaryKey(),
    ledgerId: text('ledger_id')
      .notNull()
      .references(() => ledgers.id, { onDelete: 'cascade' }),
    actorId: text('actor_id')
      .notNull()
      .references(() => users.id),
    entityType: text('entity_type', { enum: ['expense', 'settlement'] }).notNull(),
    entityId: text('entity_id').notNull(),
    action: text('action', { enum: ['created', 'updated', 'deleted'] }).notNull(),
    snapshotJson: text('snapshot_json'),
    changesJson: text('changes_json'),
    createdAt: timestampMs('created_at'),
  },
  (table) => [
    index('activity_log_ledger_idx').on(table.ledgerId, table.createdAt),
    index('activity_log_entity_idx').on(table.entityType, table.entityId),
    check('activity_log_entity_type_check', sql`${table.entityType} in ('expense', 'settlement')`),
    check('activity_log_action_check', sql`${table.action} in ('created', 'updated', 'deleted')`),
  ],
);

/**
 * One row per device that granted notification permission (decision D-020).
 * The push token is the primary key, so re-registering from the same phone
 * moves the row to whoever signed in last: pushes follow the current
 * sign-in, and a second account on one device never doubles deliveries.
 */
export const pushTokens = sqliteTable(
  'push_tokens',
  {
    token: text('token').primaryKey(), // Expo push token
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: timestampMs('created_at'),
    updatedAt: timestampMs('updated_at'),
  },
  (table) => [index('push_tokens_user_idx').on(table.userId)],
);

/**
 * One stored response per client-supplied Idempotency-Key. A retry after a
 * lost response replays the first result instead of recording a second
 * expense or settlement. Scoped by user and key; the method and path are
 * stored with the request hash so reusing a key for a different request is a conflict.
 */
export const idempotencyKeys = sqliteTable(
  'idempotency_keys',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    method: text('method').notNull(),
    path: text('path').notNull(),
    requestHash: text('request_hash'),
    status: integer('status').notNull(),
    responseJson: text('response_json').notNull(),
    createdAt: timestampMs('created_at'),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.key] }),
    index('idempotency_keys_created_idx').on(table.createdAt),
  ],
);
