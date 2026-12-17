import { eq } from 'drizzle-orm';

import type { Db } from '../db/client.js';
import { pushTokens } from '../db/schema.js';

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
/** Expo accepts at most 100 messages per request. */
const CHUNK_SIZE = 100;

export interface PushMessage {
  to: string;
  title: string;
  body: string;
  sound?: 'default';
  /** Android notification channel id; must exist on the device. */
  channelId?: string;
  data?: Record<string, unknown>;
}

interface ExpoTicket {
  status: 'ok' | 'error';
  id?: string;
  message?: string;
  details?: { error?: string; Error?: string };
}

interface ExpoResponse {
  data?: ExpoTicket[];
}

function isDeviceNotRegistered(ticket: ExpoTicket): boolean {
  // Expo has carried this error name in details.error, details.Error and
  // message across API versions; any of them means the token is dead.
  return (
    ticket.details?.error === 'DeviceNotRegistered' ||
    ticket.details?.Error === 'DeviceNotRegistered' ||
    ticket.message === 'DeviceNotRegistered'
  );
}

/**
 * Sends messages through Expo's push service and deletes tokens Expo
 * reports as DeviceNotRegistered. Returns the number of accepted tickets.
 * Throws when the service is unreachable or answers non-2xx or a shape we
 * cannot read, so callers can retry on the next scheduler tick instead of
 * recording a reminder that never went out.
 */
export async function sendPush(db: Db, messages: PushMessage[]): Promise<number> {
  let accepted = 0;
  for (let start = 0; start < messages.length; start += CHUNK_SIZE) {
    const chunk = messages.slice(start, start + CHUNK_SIZE);
    const response = await fetch(EXPO_PUSH_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(chunk),
    });
    if (!response.ok) {
      throw new Error(`expo push service answered ${response.status}`);
    }
    const payload = (await response.json()) as ExpoResponse;
    if (!Array.isArray(payload.data) || payload.data.length !== chunk.length) {
      throw new Error('expo push service answered an unexpected shape');
    }

    payload.data.forEach((ticket, index) => {
      const message = chunk[index];
      if (!message) {
        return;
      }
      if (ticket.status === 'ok') {
        accepted += 1;
        return;
      }
      if (isDeviceNotRegistered(ticket)) {
        db.delete(pushTokens).where(eq(pushTokens.token, message.to)).run();
        console.warn(`[push] dropped expired token ${message.to}`);
      } else {
        console.error(`[push] ticket rejected: ${ticket.message ?? 'unknown error'}`);
      }
    });

    if (start + CHUNK_SIZE < messages.length) {
      // Expo asks senders to pace batches rather than burst them.
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  return accepted;
}
