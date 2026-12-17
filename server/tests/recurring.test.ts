import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { eq } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { openDatabase, type OpenedDatabase } from '../src/db/client.js';
import {
  activityLog,
  expenseParticipants,
  expenses,
  ledgers,
  memberships,
  pushTokens,
  templateParticipants,
  templateReminders,
  templateRuns,
  templates,
  users,
} from '../src/db/schema.js';
import { remindDueTemplates, runDueTemplates, todayInKolkata } from '../src/services/recurring.js';

let opened: OpenedDatabase;
let tempDir = '';

const LEDGER_ID = 'ledger-recurring-test';

function insertTemplate(overrides: {
  id: string;
  mode?: 'fixed' | 'variable';
  dueDay?: number;
  amountPaise?: number | null;
  paused?: boolean;
  participants?: Array<{ userId: string; sharePaise: number | null }>;
}): void {
  const {
    id,
    mode = 'fixed',
    dueDay = 5,
    amountPaise = mode === 'fixed' ? 120000 : null,
    paused = false,
    participants = [
      { userId: 'user1', sharePaise: 60000 },
      { userId: 'user2', sharePaise: 60000 },
    ],
  } = overrides;
  opened.db
    .insert(templates)
    .values({
      id,
      ledgerId: LEDGER_ID,
      mode,
      dueDay,
      amountPaise,
      paidById: 'user1',
      category: 'rent',
      note: 'rent',
      paused,
      createdById: 'user1',
    })
    .run();
  participants.forEach((participant, position) => {
    opened.db
      .insert(templateParticipants)
      .values({
        templateId: id,
        userId: participant.userId,
        position,
        sharePaise: participant.sharePaise,
      })
      .run();
  });
}

function expenseCountForTemplate(templateId: string): number {
  const runs = opened.db
    .select()
    .from(templateRuns)
    .where(eq(templateRuns.templateId, templateId))
    .all();
  return runs.length;
}

function insertPushToken(userId: string, token: string): void {
  opened.db.insert(pushTokens).values({ token, userId }).run();
}

function reminderCountForTemplate(templateId: string): number {
  const rows = opened.db
    .select()
    .from(templateReminders)
    .where(eq(templateReminders.templateId, templateId))
    .all();
  return rows.length;
}

function tokenCountForUser(userId: string): number {
  const rows = opened.db.select().from(pushTokens).where(eq(pushTokens.userId, userId)).all();
  return rows.length;
}

beforeAll(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'kaesu-recurring-test-'));
  opened = openDatabase(join(tempDir, 'test.db'));
  const migrationsFolder = join(
    dirname(fileURLToPath(import.meta.url)),
    '..',
    'src',
    'db',
    'migrations',
  );
  migrate(opened.db, { migrationsFolder });

  const now = new Date();
  opened.db
    .insert(users)
    .values([
      { id: 'user1', name: 'Atharv', email: 'atharv@example.com' },
      { id: 'user2', name: 'Meera', email: 'meera@example.com' },
    ])
    .run();
  opened.db
    .insert(ledgers)
    .values({ id: LEDGER_ID, name: 'Recurring Flat', createdById: 'user1' })
    .run();
  opened.db
    .insert(memberships)
    .values([
      { ledgerId: LEDGER_ID, userId: 'user1', status: 'active', joinedAt: now },
      { ledgerId: LEDGER_ID, userId: 'user2', status: 'active', joinedAt: now },
    ])
    .run();
});

afterAll(() => {
  opened.sqlite.close();
  rmSync(tempDir, { recursive: true, force: true });
});

describe('fixed template auto-logging', () => {
  it('logs a due fixed template once, idempotently', () => {
    insertTemplate({ id: 'tpl-due' });
    const dueDate = '2026-12-05';

    expect(runDueTemplates(opened.db, dueDate)).toBe(1);
    expect(expenseCountForTemplate('tpl-due')).toBe(1);

    // A repeated run in the same month must not log a second expense.
    expect(runDueTemplates(opened.db, dueDate)).toBe(0);
    expect(expenseCountForTemplate('tpl-due')).toBe(1);

    const [expense] = opened.db
      .select()
      .from(expenses)
      .innerJoin(templateRuns, eq(expenses.id, templateRuns.expenseId))
      .where(eq(templateRuns.templateId, 'tpl-due'))
      .limit(1)
      .all();
    expect(expense?.expenses.happenedOn).toBe(dueDate);
    expect(expense?.expenses.amountPaise).toBe(120000);
    expect(expense?.expenses.createdById).toBe('user1');

    const participants = opened.db
      .select()
      .from(expenseParticipants)
      .where(eq(expenseParticipants.expenseId, expense?.expenses.id as string))
      .orderBy(expenseParticipants.position)
      .all();
    expect(participants.map((participant) => participant.sharePaise)).toEqual([60000, 60000]);
  });

  it('keeps the template shares exact when the template is exact', () => {
    insertTemplate({
      id: 'tpl-exact',
      amountPaise: 150000,
      participants: [
        { userId: 'user1', sharePaise: 100000 },
        { userId: 'user2', sharePaise: 50000 },
      ],
    });

    expect(runDueTemplates(opened.db, '2026-12-05')).toBe(1);

    const [run] = opened.db
      .select()
      .from(templateRuns)
      .where(eq(templateRuns.templateId, 'tpl-exact'))
      .limit(1)
      .all();
    const participants = opened.db
      .select()
      .from(expenseParticipants)
      .where(eq(expenseParticipants.expenseId, run?.expenseId as string))
      .orderBy(expenseParticipants.position)
      .all();
    expect(participants.map((participant) => participant.sharePaise)).toEqual([100000, 50000]);
  });

  it('writes an activity created row for the auto-logged expense', () => {
    const [run] = opened.db
      .select()
      .from(templateRuns)
      .where(eq(templateRuns.templateId, 'tpl-due'))
      .limit(1)
      .all();
    const rows = opened.db
      .select()
      .from(activityLog)
      .where(eq(activityLog.entityId, run?.expenseId as string))
      .all();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.action).toBe('created');
    expect(rows[0]?.actorId).toBe('user1');
  });

  it('skips paused templates, variable templates, and non-due days', () => {
    insertTemplate({ id: 'tpl-paused', paused: true });
    insertTemplate({ id: 'tpl-variable', mode: 'variable', amountPaise: null });
    insertTemplate({ id: 'tpl-otherday', dueDay: 12 });

    // 2026-12-12 is not the 5th, so only due templates would run anyway;
    // assert none of the three ever produce a run on their own due dates.
    expect(runDueTemplates(opened.db, '2026-12-05')).toBe(0);
    expect(expenseCountForTemplate('tpl-paused')).toBe(0);
    expect(expenseCountForTemplate('tpl-variable')).toBe(0);
    expect(expenseCountForTemplate('tpl-otherday')).toBe(0);

    expect(runDueTemplates(opened.db, '2026-12-12')).toBe(1);
    expect(expenseCountForTemplate('tpl-otherday')).toBe(1);
    expect(expenseCountForTemplate('tpl-paused')).toBe(0);
    expect(expenseCountForTemplate('tpl-variable')).toBe(0);
  });

  it('pushes an auto-logged fixed template to the other people on it', async () => {
    insertTemplate({ id: 'tpl-autolog-push', dueDay: 13 });
    insertPushToken('user2', 'ExpoPushToken[autolog-device]');
    const fetchMock = vi.fn(async (_url: unknown, init?: { body?: string }) => {
      const sent = JSON.parse(String(init?.body)) as unknown[];
      return { ok: true, json: async () => ({ data: sent.map(() => ({ status: 'ok' })) }) };
    });
    vi.stubGlobal('fetch', fetchMock);
    try {
      expect(runDueTemplates(opened.db, '2026-12-13')).toBe(1);
      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
      const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as Array<{
        to: string;
        title: string;
        body: string;
        data: Record<string, unknown>;
      }>;
      expect(body[0]).toMatchObject({
        to: 'ExpoPushToken[autolog-device]',
        title: 'Rent bill logged',
        body: '₹1,200 in Recurring Flat · auto-logged · rent',
        data: { kind: 'expense_created', ledgerId: LEDGER_ID },
      });
    } finally {
      vi.unstubAllGlobals();
      opened.db.delete(pushTokens).where(eq(pushTokens.userId, 'user2')).run();
    }
  });

  it('a paused template stops future runs without touching past ones', () => {
    insertTemplate({ id: 'tpl-pause-cycle', dueDay: 6 });
    expect(runDueTemplates(opened.db, '2026-11-06')).toBe(1);

    opened.db
      .update(templates)
      .set({ paused: true })
      .where(eq(templates.id, 'tpl-pause-cycle'))
      .run();
    expect(runDueTemplates(opened.db, '2026-12-06')).toBe(0);
    expect(expenseCountForTemplate('tpl-pause-cycle')).toBe(1);

    opened.db
      .update(templates)
      .set({ paused: false })
      .where(eq(templates.id, 'tpl-pause-cycle'))
      .run();
    expect(runDueTemplates(opened.db, '2027-01-06')).toBe(1);
    expect(expenseCountForTemplate('tpl-pause-cycle')).toBe(2);
  });
});

describe('todayInKolkata', () => {
  it('reads the calendar date in IST, not the server UTC clock', () => {
    // 18:00 UTC on the 17th is 23:30 IST on the 17th.
    expect(todayInKolkata(new Date('2026-12-17T18:00:00Z'))).toBe('2026-12-17');
    // 19:00 UTC on the 17th is 00:30 IST on the 18th.
    expect(todayInKolkata(new Date('2026-12-17T19:00:00Z'))).toBe('2026-12-18');
  });
});

describe('variable template due-day reminders', () => {
  const fetchMock = vi.fn(async (_url: unknown, _init?: unknown): Promise<unknown> => ({
    ok: true,
    json: async () => ({ data: [{ status: 'ok' }] }),
  }));

  function sentBody(call: number): Array<{
    to: string;
    title: string;
    body: string;
    channelId?: string;
    data: Record<string, unknown>;
  }> {
    const init = fetchMock.mock.calls[call]?.[1] as { body: string } | undefined;
    if (!init) {
      throw new Error(`no fetch call at index ${call}`);
    }
    return JSON.parse(init.body) as Array<{
      to: string;
      title: string;
      body: string;
      data: Record<string, unknown>;
    }>;
  }

  beforeEach(() => {
    fetchMock.mockClear();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    // Tokens are keyed by user, so each test controls its own device set.
    opened.db.delete(pushTokens).run();
  });

  it('reminds the payer once per due date with ids only in the data payload', async () => {
    insertTemplate({ id: 'tpl-remind', mode: 'variable', amountPaise: null, dueDay: 7 });
    insertPushToken('user1', 'ExpoPushToken[remind-device]');
    const dueDate = '2026-12-07';

    expect(await remindDueTemplates(opened.db, dueDate)).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [message] = sentBody(0);
    expect(message?.to).toBe('ExpoPushToken[remind-device]');
    expect(message?.title).toBe('Rent bill due today');
    expect(message?.data).toEqual({
      kind: 'template_due',
      ledgerId: LEDGER_ID,
      templateId: 'tpl-remind',
    });
    // The body names the bill and ledger so the tap has context (D-025).
    expect(message?.body).toBe('rent in Recurring Flat. Enter the amount.');
    expect(message?.channelId).toBe('default');

    // The hourly tick must not send the same reminder twice.
    expect(await remindDueTemplates(opened.db, dueDate)).toBe(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(reminderCountForTemplate('tpl-remind')).toBe(1);
  });

  it('skips paused templates, fixed templates, and other days', async () => {
    insertTemplate({
      id: 'tpl-remind-paused',
      mode: 'variable',
      amountPaise: null,
      dueDay: 7,
      paused: true,
    });
    insertTemplate({ id: 'tpl-remind-fixed' }); // fixed, due day 5
    insertTemplate({ id: 'tpl-remind-otherday', mode: 'variable', amountPaise: null, dueDay: 12 });
    insertPushToken('user1', 'ExpoPushToken[skip-device]');

    expect(await remindDueTemplates(opened.db, '2026-12-07')).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(reminderCountForTemplate('tpl-remind-paused')).toBe(0);
    expect(reminderCountForTemplate('tpl-remind-fixed')).toBe(0);
    expect(reminderCountForTemplate('tpl-remind-otherday')).toBe(0);
  });

  it('sends nothing while the payer has no device, then catches up once they register', async () => {
    insertTemplate({ id: 'tpl-remind-notoken', mode: 'variable', amountPaise: null, dueDay: 8 });
    const dueDate = '2026-12-08';

    expect(await remindDueTemplates(opened.db, dueDate)).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(reminderCountForTemplate('tpl-remind-notoken')).toBe(0);

    insertPushToken('user1', 'ExpoPushToken[late-device]');
    expect(await remindDueTemplates(opened.db, dueDate)).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sentBody(0)[0]?.to).toBe('ExpoPushToken[late-device]');
  });

  it('records nothing when the send fails, so the next tick retries', async () => {
    insertTemplate({ id: 'tpl-remind-retry', mode: 'variable', amountPaise: null, dueDay: 9 });
    insertPushToken('user1', 'ExpoPushToken[retry-device]');
    const dueDate = '2026-12-09';

    fetchMock.mockImplementationOnce(async () => {
      throw new Error('network down');
    });
    expect(await remindDueTemplates(opened.db, dueDate)).toBe(0);
    expect(reminderCountForTemplate('tpl-remind-retry')).toBe(0);

    expect(await remindDueTemplates(opened.db, dueDate)).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(reminderCountForTemplate('tpl-remind-retry')).toBe(1);
  });

  it('drops tokens Expo reports as DeviceNotRegistered and stops retrying them', async () => {
    insertTemplate({ id: 'tpl-remind-expired', mode: 'variable', amountPaise: null, dueDay: 10 });
    insertPushToken('user1', 'ExpoPushToken[expired-device]');
    const dueDate = '2026-12-10';

    fetchMock.mockImplementationOnce(async () => ({
      ok: true,
      json: async () => ({
        data: [
          {
            status: 'error',
            message: 'DeviceNotRegistered',
            details: { error: 'DeviceNotRegistered' },
          },
        ],
      }),
    }));

    expect(await remindDueTemplates(opened.db, dueDate)).toBe(0);
    expect(tokenCountForUser('user1')).toBe(0);
    expect(reminderCountForTemplate('tpl-remind-expired')).toBe(0);

    // No tokens remain, so the next tick makes no second request.
    expect(await remindDueTemplates(opened.db, dueDate)).toBe(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
