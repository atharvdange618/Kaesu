import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { openDatabase, type OpenedDatabase } from '../src/db/client.js';
import { ledgers, pushTokens, users } from '../src/db/schema.js';
import type { ExpenseSnapshot, SettlementSnapshot } from '../src/services/activity.js';
import {
  dispatchNotification,
  expenseRecipientIds,
  notifyExpenseCreated,
  notifyExpenseDeleted,
  notifyExpenseUpdated,
  notifySettlementCreated,
  notifySettlementDeleted,
  notifySettlementUpdated,
  settlementRecipientIds,
} from '../src/services/notifications.js';

let opened: OpenedDatabase;
let tempDir = '';

const LEDGER_ID = 'ledger-notify-test';

function expenseSnapshot(overrides: Partial<ExpenseSnapshot> = {}): ExpenseSnapshot {
  return {
    id: 'expense-1',
    ledgerId: LEDGER_ID,
    paidById: 'user1',
    paidByName: 'Atharv',
    amountPaise: 60000,
    category: 'rent',
    note: 'rent',
    happenedOn: '2026-12-05',
    participants: [
      { userId: 'user1', sharePaise: 30000 },
      { userId: 'user2', sharePaise: 30000 },
    ],
    ...overrides,
  };
}

function settlementSnapshot(overrides: Partial<SettlementSnapshot> = {}): SettlementSnapshot {
  return {
    id: 'settlement-1',
    ledgerId: LEDGER_ID,
    fromUserId: 'user2',
    toUserId: 'user1',
    amountPaise: 30000,
    paidOn: '2026-12-06',
    note: 'rent share',
    utr: null,
    expenseId: null,
    ...overrides,
  };
}

interface SentMessage {
  to: string;
  title: string;
  body: string;
  channelId?: string;
  data: Record<string, unknown>;
}

const fetchMock = vi.fn(async (_url: unknown, init?: { body?: string }): Promise<unknown> => {
  const sent = JSON.parse(String(init?.body)) as unknown[];
  return { ok: true, json: async () => ({ data: sent.map(() => ({ status: 'ok' })) }) };
});

function sent(): SentMessage[] {
  const messages: SentMessage[] = [];
  for (const call of fetchMock.mock.calls) {
    messages.push(...(JSON.parse(String(call[1]?.body)) as SentMessage[]));
  }
  return messages;
}

beforeAll(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'kaesu-notify-test-'));
  opened = openDatabase(join(tempDir, 'test.db'));
  const migrationsFolder = join(
    dirname(fileURLToPath(import.meta.url)),
    '..',
    'src',
    'db',
    'migrations',
  );
  migrate(opened.db, { migrationsFolder });

  opened.db
    .insert(users)
    .values([
      { id: 'user1', name: 'Atharv', email: 'atharv@example.com' },
      { id: 'user2', name: 'Meera', email: 'meera@example.com' },
      { id: 'user3', name: 'Jay', email: 'jay@example.com' },
    ])
    .run();
  opened.db.insert(ledgers).values({ id: LEDGER_ID, name: 'Flat 402', createdById: 'user1' }).run();
  opened.db
    .insert(pushTokens)
    .values([
      { token: 'ExpoPushToken[user1-device]', userId: 'user1' },
      { token: 'ExpoPushToken[user2-device]', userId: 'user2' },
      { token: 'ExpoPushToken[user3-device]', userId: 'user3' },
    ])
    .run();
});

afterAll(() => {
  opened.sqlite.close();
  rmSync(tempDir, { recursive: true, force: true });
});

afterEach(() => {
  fetchMock.mockClear();
  vi.unstubAllGlobals();
});

describe('recipient selection', () => {
  it('picks the payer and participants, minus the actor', () => {
    expect(expenseRecipientIds([expenseSnapshot()], 'user1')).toEqual(['user2']);
    expect(expenseRecipientIds([expenseSnapshot()], 'user3').sort()).toEqual(['user1', 'user2']);
  });

  it('covers both the before and after people on an edit', () => {
    const before = expenseSnapshot();
    const after = expenseSnapshot({
      participants: [
        { userId: 'user1', sharePaise: 30000 },
        { userId: 'user3', sharePaise: 30000 },
      ],
    });
    expect(expenseRecipientIds([before, after], 'user1').sort()).toEqual(['user2', 'user3']);
  });

  it('picks both sides of a settlement, minus the actor', () => {
    expect(settlementRecipientIds(settlementSnapshot(), 'user1')).toEqual(['user2']);
    expect(settlementRecipientIds(settlementSnapshot(), 'user3').sort()).toEqual([
      'user1',
      'user2',
    ]);
  });
});

describe('targeted push notifications', () => {
  it('notifies only the other people on a new expense with exact details', async () => {
    vi.stubGlobal('fetch', fetchMock);
    const snapshot = expenseSnapshot();

    expect(await notifyExpenseCreated(opened.db, { actorId: 'user1', snapshot })).toBe(1);

    const messages = sent();
    expect(messages).toHaveLength(1);
    expect(messages[0]).toEqual({
      to: 'ExpoPushToken[user2-device]',
      title: 'Atharv added Rent',
      body: '₹600 in Flat 402 · rent',
      sound: 'default',
      channelId: 'default',
      data: {
        kind: 'expense_created',
        ledgerId: LEDGER_ID,
        expenseId: 'expense-1',
      },
    });
  });

  it('names an auto-logged bill as logged instead of an actor action', async () => {
    vi.stubGlobal('fetch', fetchMock);
    expect(
      await notifyExpenseCreated(opened.db, {
        actorId: 'user1',
        snapshot: expenseSnapshot(),
        autoLogged: true,
      }),
    ).toBe(1);
    expect(sent()[0]?.title).toBe('Rent bill logged');
    expect(sent()[0]?.body).toBe('₹600 in Flat 402 · auto-logged · rent');
  });

  it('notifies removed and added people on an edit, never the actor', async () => {
    vi.stubGlobal('fetch', fetchMock);
    const before = expenseSnapshot();
    const after = expenseSnapshot({
      amountPaise: 90000,
      participants: [
        { userId: 'user1', sharePaise: 30000 },
        { userId: 'user3', sharePaise: 30000 },
      ],
    });

    expect(await notifyExpenseUpdated(opened.db, { actorId: 'user1', before, after })).toBe(2);

    const recipients = sent()
      .map((message) => message.to)
      .sort();
    expect(recipients).toEqual(['ExpoPushToken[user2-device]', 'ExpoPushToken[user3-device]']);
    expect(sent().every((message) => message.title === 'Atharv updated Rent')).toBe(true);
    expect(sent().every((message) => message.body === '₹600 → ₹900 in Flat 402 · rent')).toBe(true);
  });

  it('notifies the people on a deleted expense', async () => {
    vi.stubGlobal('fetch', fetchMock);

    expect(
      await notifyExpenseDeleted(opened.db, { actorId: 'user2', snapshot: expenseSnapshot() }),
    ).toBe(1);
    expect(sent().map((message) => message.to)).toEqual(['ExpoPushToken[user1-device]']);
    expect(sent()[0]?.title).toBe('Meera deleted Rent');
    expect(sent()[0]?.body).toBe('₹600 in Flat 402 · rent');
    expect(sent()[0]?.data).toEqual({
      kind: 'expense_deleted',
      ledgerId: LEDGER_ID,
      expenseId: 'expense-1',
    });
  });

  it('notifies the other side of a settlement', async () => {
    vi.stubGlobal('fetch', fetchMock);

    expect(
      await notifySettlementCreated(opened.db, {
        actorId: 'user2',
        snapshot: settlementSnapshot(),
      }),
    ).toBe(1);
    expect(sent()).toEqual([
      {
        to: 'ExpoPushToken[user1-device]',
        title: 'Meera paid Atharv',
        body: '₹300 in Flat 402 · rent share',
        sound: 'default',
        channelId: 'default',
        data: {
          kind: 'settlement_created',
          ledgerId: LEDGER_ID,
          settlementId: 'settlement-1',
        },
      },
    ]);
  });

  it('notifies both old and new sides when a settlement is edited', async () => {
    vi.stubGlobal('fetch', fetchMock);
    const before = settlementSnapshot();
    const after = settlementSnapshot({
      fromUserId: 'user3',
      toUserId: 'user1',
      amountPaise: 45000,
      note: 'full share',
    });

    expect(await notifySettlementUpdated(opened.db, { actorId: 'user1', before, after })).toBe(2);

    const recipients = sent()
      .map((message) => message.to)
      .sort();
    expect(recipients).toEqual(['ExpoPushToken[user2-device]', 'ExpoPushToken[user3-device]']);
    expect(sent().every((message) => message.title === 'Atharv updated a settlement')).toBe(true);
    expect(sent().every((message) => message.body === '₹300 → ₹450 in Flat 402 · full share')).toBe(
      true,
    );
    expect(sent()[0]?.data).toEqual({
      kind: 'settlement_updated',
      ledgerId: LEDGER_ID,
      settlementId: 'settlement-1',
    });
  });

  it('notifies the other side when a settlement is deleted', async () => {
    vi.stubGlobal('fetch', fetchMock);

    expect(
      await notifySettlementDeleted(opened.db, {
        actorId: 'user2',
        snapshot: settlementSnapshot(),
      }),
    ).toBe(1);
    expect(sent()).toEqual([
      {
        to: 'ExpoPushToken[user1-device]',
        title: 'Meera deleted a settlement',
        body: '₹300 in Flat 402 · rent share',
        sound: 'default',
        channelId: 'default',
        data: {
          kind: 'settlement_deleted',
          ledgerId: LEDGER_ID,
          settlementId: 'settlement-1',
        },
      },
    ]);
  });

  it('sends nothing when the actor is the only person on the entry', async () => {
    vi.stubGlobal('fetch', fetchMock);
    const solo = expenseSnapshot({
      participants: [{ userId: 'user1', sharePaise: 60000 }],
    });

    expect(await notifyExpenseCreated(opened.db, { actorId: 'user1', snapshot: solo })).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('logs a failed send instead of throwing from the route wrapper', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, status: 503, json: async () => ({}) })),
    );
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      dispatchNotification(
        notifyExpenseCreated(opened.db, { actorId: 'user1', snapshot: expenseSnapshot() }),
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(errorSpy).toHaveBeenCalled();
    } finally {
      errorSpy.mockRestore();
    }
  });
});
