import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { openDatabase, type OpenedDatabase } from '../src/db/client.js';
import { pushTokens, users } from '../src/db/schema.js';
import { sendPush, type PushMessage } from '../src/services/push.js';

let opened: OpenedDatabase;
let tempDir = '';

function message(to: string): PushMessage {
  return { to, title: 'Bill due today', body: 'Open Kaesu to enter the amount.' };
}

function jsonResponse(body: unknown): {
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
} {
  return { ok: true, status: 200, json: async () => body };
}

beforeAll(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'kaesu-push-test-'));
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
    .values({ id: 'user-push', name: 'Push', email: 'push@example.com' })
    .run();
  opened.db
    .insert(pushTokens)
    .values([
      { token: 'ExpoPushToken[keep]', userId: 'user-push' },
      { token: 'ExpoPushToken[drop]', userId: 'user-push' },
      { token: 'ExpoPushToken[recover]', userId: 'user-push' },
    ])
    .run();
});

afterAll(() => {
  opened.sqlite.close();
  rmSync(tempDir, { recursive: true, force: true });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('expo push sender', () => {
  it('splits more than 100 messages across requests', async () => {
    const messages = Array.from({ length: 101 }, (_, index) =>
      message(`ExpoPushToken[m-${index}]`),
    );
    const fetchMock = vi.fn(async (_url: unknown, init?: { body?: string }) => {
      const sent = JSON.parse(String(init?.body)) as unknown[];
      return jsonResponse({ data: sent.map(() => ({ status: 'ok' })) });
    });
    vi.stubGlobal('fetch', fetchMock);

    expect(await sendPush(opened.db, messages)).toBe(101);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const firstBatch = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as unknown[];
    const secondBatch = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body)) as unknown[];
    expect(firstBatch).toHaveLength(100);
    expect(secondBatch).toHaveLength(1);
  });

  it('throws when the service answers non-2xx so the caller can retry', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, status: 503, json: async () => ({}) })),
    );
    await expect(sendPush(opened.db, [message('ExpoPushToken[a]')])).rejects.toThrow('503');
  });

  it('throws on a response shape it cannot read', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ nope: true })),
    );
    await expect(sendPush(opened.db, [message('ExpoPushToken[a]')])).rejects.toThrow(
      'unexpected shape',
    );
  });

  it('drops DeviceNotRegistered tokens and keeps every other row', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        data: [
          { status: 'ok' },
          {
            status: 'error',
            message: 'DeviceNotRegistered',
            details: { error: 'DeviceNotRegistered' },
          },
          { status: 'error', message: 'MessageTooBig', details: { error: 'MessageTooBig' } },
        ],
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const accepted = await sendPush(opened.db, [
      message('ExpoPushToken[keep]'),
      message('ExpoPushToken[drop]'),
      message('ExpoPushToken[recover]'),
    ]);
    expect(accepted).toBe(1);

    const rows = opened.db.select().from(pushTokens).all();
    expect(rows.map((row) => row.token).sort()).toEqual([
      'ExpoPushToken[keep]',
      'ExpoPushToken[recover]',
    ]);
  });
});
