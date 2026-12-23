/**
 * Typed client for the Kaesu server API (Express 5 + SQLite, decision D-012).
 * Amounts stay integer paise end to end (D-019). Every response is checked
 * at this boundary before the UI sees it.
 */

export class ApiClientError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
  }
}

export interface SyncedUser {
  id: string;
  name: string;
  email: string;
  upiId: string | null;
}

export interface AccountDeletionPreview {
  pending: boolean;
  openBalances: { id: string; name: string; netPaise: number }[];
  ledgers: {
    id: string;
    name: string;
    hasOtherMembers: boolean;
    successors: { id: string; name: string }[];
  }[];
}

export interface LedgerSummary {
  id: string;
  name: string;
  createdById: string | null;
  status: 'active' | 'former';
  memberCount: number;
}

export interface LedgerDetail {
  id: string;
  name: string;
  createdById: string;
}

export interface LedgerMember {
  userId: string;
  name: string;
  email: string;
  upiId: string | null;
  status: 'active' | 'former';
}

export interface BalancePosition {
  userId: string;
  name: string;
  status: 'active' | 'former';
  isFormer: boolean;
  netPaise: number;
}

export interface BalanceTransfer {
  fromUserId: string;
  toUserId: string;
  amountPaise: number;
}

export interface LedgerBalances {
  positions: BalancePosition[];
  transfers: BalanceTransfer[];
}

export interface ExpenseParticipant {
  userId: string;
  /** Stored share in paise. */
  sharePaise: number;
}

export interface ExpenseParticipantInput {
  userId: string;
  sharePaise: number;
}

export interface Expense {
  id: string;
  ledgerId: string;
  paidById: string;
  paidByName: string;
  participantIds: string[];
  participants: ExpenseParticipant[];
  amountPaise: number;
  category: string;
  note: string;
  happenedOn: string;
}

export interface Settlement {
  id: string;
  ledgerId: string;
  fromUserId: string;
  toUserId: string;
  fromUserName: string;
  toUserName: string;
  amountPaise: number;
  paidOn: string;
  note: string;
  utr: string | null;
  /** Expense whose share this payment settles, or null for an ordinary payment. */
  expenseId: string | null;
}

export interface ExpenseSnapshot {
  id: string;
  ledgerId: string;
  paidById: string;
  paidByName: string;
  amountPaise: number;
  category: string;
  note: string;
  happenedOn: string;
  participants: ExpenseParticipant[];
}

export interface SettlementSnapshot {
  id: string;
  ledgerId: string;
  fromUserId: string;
  toUserId: string;
  amountPaise: number;
  paidOn: string;
  note: string;
  utr: string | null;
  expenseId: string | null;
}

export interface ActivityChange {
  from: unknown;
  to: unknown;
}

export interface ActivityEntry {
  id: string;
  ledgerId: string;
  actorId: string;
  actorName: string;
  entityType: 'expense' | 'settlement';
  entityId: string;
  action: 'created' | 'updated' | 'deleted';
  snapshot: ExpenseSnapshot | SettlementSnapshot | null;
  changes: Record<string, ActivityChange> | null;
  createdAt: string;
}

export interface CreatedInvite {
  id: string;
  code: string;
  url: string;
  expiresAt: string;
}

export interface LedgerInvite {
  id: string;
  code: string;
  url: string;
  createdById: string;
  createdByName: string;
  createdAt: string;
  expiresAt: string | null;
}

export interface JoinedLedger {
  id: string;
  name: string;
}

export interface CreateExpenseInput {
  paidById: string;
  /** Equal split among these participants. Send exactly one of participantIds or participants. */
  participantIds?: string[];
  /** Exact per-person shares in paise. Send exactly one of participantIds or participants. */
  participants?: ExpenseParticipantInput[];
  amountPaise: number;
  category: string;
  note: string;
  happenedOn: string;
  /** Also start a fixed monthly template from this expense when present. */
  recurring?: { dueDay: number };
}

export interface CreateSettlementInput {
  fromUserId: string;
  toUserId: string;
  amountPaise: number;
  paidOn: string;
  note: string;
  utr?: string;
  /** Link this payment to an expense share; null unlinks on edit, undefined keeps it. */
  expenseId?: string | null;
}

export interface RecurringTemplate {
  id: string;
  ledgerId: string;
  mode: 'fixed' | 'variable';
  dueDay: number;
  amountPaise: number | null;
  splitMode: 'equal' | 'exact';
  paidById: string;
  paidByName: string;
  category: string;
  note: string;
  paused: boolean;
  participantIds: string[];
  /** Stored share in paise; null while the template is variable (D-022). */
  participants: Array<{ userId: string; sharePaise: number | null }>;
}

export interface TemplateInput {
  mode: 'fixed' | 'variable';
  dueDay: number;
  /** Required for fixed templates, omitted for variable ones (D-017). */
  amountPaise?: number;
  splitMode?: 'equal' | 'exact';
  paidById: string;
  category: string;
  note: string;
  participantIds?: string[];
  participants?: ExpenseParticipantInput[];
}

export interface KaesuApi {
  previewAccountDeletion(): Promise<AccountDeletionPreview>;
  deleteAccount(transfers: { ledgerId: string; successorId: string }[]): Promise<void>;
  syncUser(): Promise<SyncedUser>;
  setMyUpiId(upiId: string): Promise<SyncedUser>;
  listLedgers(): Promise<LedgerSummary[]>;
  createLedger(name: string, idempotencyKey?: string): Promise<LedgerDetail>;
  deleteLedger(ledgerId: string): Promise<{ id: string }>;
  getLedger(ledgerId: string): Promise<{ ledger: LedgerDetail; members: LedgerMember[] }>;
  markMemberFormer(ledgerId: string, memberId: string): Promise<{ userId: string }>;
  getBalances(ledgerId: string): Promise<LedgerBalances>;
  getExpenses(ledgerId: string): Promise<Expense[]>;
  createInvite(ledgerId: string): Promise<CreatedInvite>;
  listInvites(ledgerId: string): Promise<LedgerInvite[]>;
  revokeInvite(ledgerId: string, inviteId: string): Promise<{ id: string }>;
  acceptInvite(code: string, idempotencyKey?: string): Promise<JoinedLedger>;
  createExpense(
    ledgerId: string,
    input: CreateExpenseInput,
    idempotencyKey?: string,
  ): Promise<{ id: string }>;
  updateExpense(
    ledgerId: string,
    expenseId: string,
    input: CreateExpenseInput,
  ): Promise<{ id: string }>;
  deleteExpense(ledgerId: string, expenseId: string): Promise<{ id: string }>;
  restoreExpense(
    ledgerId: string,
    expenseId: string,
    idempotencyKey?: string,
  ): Promise<{ id: string }>;
  createSettlement(
    ledgerId: string,
    input: CreateSettlementInput,
    idempotencyKey?: string,
  ): Promise<{ id: string }>;
  updateSettlement(
    ledgerId: string,
    settlementId: string,
    input: CreateSettlementInput,
  ): Promise<{ id: string }>;
  deleteSettlement(ledgerId: string, settlementId: string): Promise<{ id: string }>;
  getSettlements(ledgerId: string): Promise<Settlement[]>;
  getActivity(ledgerId: string): Promise<ActivityEntry[]>;
  listTemplates(ledgerId: string): Promise<RecurringTemplate[]>;
  createTemplate(
    ledgerId: string,
    input: TemplateInput,
    idempotencyKey?: string,
  ): Promise<{ id: string }>;
  updateTemplate(
    ledgerId: string,
    templateId: string,
    input: TemplateInput,
  ): Promise<{ id: string }>;
  pauseTemplate(ledgerId: string, templateId: string): Promise<{ id: string; paused: boolean }>;
  resumeTemplate(ledgerId: string, templateId: string): Promise<{ id: string; paused: boolean }>;
  registerPushToken(token: string): Promise<{ token: string }>;
  unregisterPushToken(token: string): Promise<{ token: string }>;
}

function parseSyncedUser(record: Record<string, unknown>, status: number): SyncedUser {
  const user = recordField(record, 'user', status);
  return {
    id: stringField(user, 'id', status),
    name: stringField(user, 'name', status),
    email: stringField(user, 'email', status),
    upiId: nullableStringField(user, 'upiId', status),
  };
}

type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

export interface ApiClientDeps {
  baseUrl: string;
  getToken: () => Promise<string | null>;
  fetchFn?: FetchFn;
  timeoutMs?: number;
  /** Backoff waits between retryable attempts. Defaults to 400ms then 1200ms. */
  retryDelaysMs?: readonly number[];
}

/** One key per user action, reused on every retry of that action. */
export function newIdempotencyKey(): string {
  const cryptoObject = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (cryptoObject?.randomUUID) {
    return cryptoObject.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}${Math.random()
    .toString(36)
    .slice(2)}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * API base URL: explicit env value wins, otherwise the Android emulator
 * reaches the host machine at 10.0.2.2 and every other target uses localhost.
 */
export function resolveApiBaseUrl(explicit: string | undefined, os: string): string {
  const trimmed = explicit?.trim();
  if (trimmed) {
    return trimmed.replace(/\/+$/, '');
  }
  return os === 'android' ? 'http://10.0.2.2:3001' : 'http://localhost:3001';
}

/**
 * Which ledger home opens on: the stored choice when it is still in the
 * list, else the first active ledger, else the first ledger at all.
 */
export function resolveLedgerSelection(
  ledgers: readonly LedgerSummary[],
  storedId: string | null,
): LedgerSummary | null {
  if (storedId) {
    const stored = ledgers.find((ledger) => ledger.id === storedId);
    if (stored) {
      return stored;
    }
  }
  return ledgers.find((ledger) => ledger.status === 'active') ?? ledgers[0] ?? null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function malformed(status: number): ApiClientError {
  return new ApiClientError(status, 'The server sent a reply the app could not read. Try again.');
}

function stringField(record: Record<string, unknown>, key: string, status: number): string {
  const value = record[key];
  if (typeof value !== 'string') {
    throw malformed(status);
  }
  return value;
}

function nullableStringField(
  record: Record<string, unknown>,
  key: string,
  status: number,
): string | null {
  const value = record[key];
  if (value === null || typeof value === 'string') {
    return value;
  }
  throw malformed(status);
}

function numberField(record: Record<string, unknown>, key: string, status: number): number {
  const value = record[key];
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw malformed(status);
  }
  return value;
}

function nullableNumberField(
  record: Record<string, unknown>,
  key: string,
  status: number,
): number | null {
  const value = record[key];
  if (value === null || (typeof value === 'number' && Number.isFinite(value))) {
    return value;
  }
  throw malformed(status);
}

function booleanField(record: Record<string, unknown>, key: string, status: number): boolean {
  const value = record[key];
  if (typeof value !== 'boolean') {
    throw malformed(status);
  }
  return value;
}

function recordField(
  record: Record<string, unknown>,
  key: string,
  status: number,
): Record<string, unknown> {
  const value = record[key];
  if (!isRecord(value)) {
    throw malformed(status);
  }
  return value;
}

function arrayField(record: Record<string, unknown>, key: string, status: number): unknown[] {
  const value = record[key];
  if (!Array.isArray(value)) {
    throw malformed(status);
  }
  return value;
}

function stringArrayField(record: Record<string, unknown>, key: string, status: number): string[] {
  return arrayField(record, key, status).map((entry) => {
    if (typeof entry !== 'string') {
      throw malformed(status);
    }
    return entry;
  });
}

function nullableRecordField(
  record: Record<string, unknown>,
  key: string,
  status: number,
): Record<string, unknown> | null {
  const value = record[key];
  if (value === null) {
    return null;
  }
  if (!isRecord(value)) {
    throw malformed(status);
  }
  return value;
}

function recordsOf(value: unknown, status: number): Record<string, unknown>[] {
  if (!Array.isArray(value)) {
    throw malformed(status);
  }
  return value.map((entry) => {
    if (!isRecord(entry)) {
      throw malformed(status);
    }
    return entry;
  });
}

function membershipStatus(value: string, status: number): 'active' | 'former' {
  if (value === 'active' || value === 'former') {
    return value;
  }
  throw malformed(status);
}

function templateMode(value: string, status: number): 'fixed' | 'variable' {
  if (value === 'fixed' || value === 'variable') {
    return value;
  }
  throw malformed(status);
}

function splitMode(value: string, status: number): 'equal' | 'exact' {
  if (value === 'equal' || value === 'exact') {
    return value;
  }
  throw malformed(status);
}

function parseRecurringTemplate(
  record: Record<string, unknown>,
  status: number,
): RecurringTemplate {
  return {
    id: stringField(record, 'id', status),
    ledgerId: stringField(record, 'ledgerId', status),
    mode: templateMode(stringField(record, 'mode', status), status),
    dueDay: numberField(record, 'dueDay', status),
    amountPaise: nullableNumberField(record, 'amountPaise', status),
    splitMode: splitMode(stringField(record, 'splitMode', status), status),
    paidById: stringField(record, 'paidById', status),
    paidByName: stringField(record, 'paidByName', status),
    category: stringField(record, 'category', status),
    note: stringField(record, 'note', status),
    paused: booleanField(record, 'paused', status),
    participantIds: stringArrayField(record, 'participantIds', status),
    participants: recordsOf(arrayField(record, 'participants', status), status).map(
      (participant) => ({
        userId: stringField(participant, 'userId', status),
        sharePaise: nullableNumberField(participant, 'sharePaise', status),
      }),
    ),
  };
}

function fallbackMessage(status: number): string {
  if (status === 401) {
    return 'Your session has expired. Sign in again.';
  }
  if (status === 400) {
    return 'That did not look right. Check the details and try again.';
  }
  if (status === 404) {
    return 'That ledger could not be found.';
  }
  if (status === 409) {
    return 'That conflicts with what is already saved.';
  }
  if (status >= 500) {
    return 'The server ran into a problem. Try again in a moment.';
  }
  return `The request failed (${status}). Try again.`;
}

function parseExpenseSnapshot(record: Record<string, unknown>, status: number): ExpenseSnapshot {
  return {
    id: stringField(record, 'id', status),
    ledgerId: stringField(record, 'ledgerId', status),
    paidById: stringField(record, 'paidById', status),
    paidByName: stringField(record, 'paidByName', status),
    amountPaise: numberField(record, 'amountPaise', status),
    category: stringField(record, 'category', status),
    note: stringField(record, 'note', status),
    happenedOn: stringField(record, 'happenedOn', status),
    participants: recordsOf(arrayField(record, 'participants', status), status).map(
      (participant) => ({
        userId: stringField(participant, 'userId', status),
        sharePaise: numberField(participant, 'sharePaise', status),
      }),
    ),
  };
}

function parseSettlementSnapshot(
  record: Record<string, unknown>,
  status: number,
): SettlementSnapshot {
  return {
    id: stringField(record, 'id', status),
    ledgerId: stringField(record, 'ledgerId', status),
    fromUserId: stringField(record, 'fromUserId', status),
    toUserId: stringField(record, 'toUserId', status),
    amountPaise: numberField(record, 'amountPaise', status),
    paidOn: stringField(record, 'paidOn', status),
    note: stringField(record, 'note', status),
    utr: nullableStringField(record, 'utr', status),
    // Older activity rows predate expense links, so a missing field means null.
    expenseId:
      record.expenseId === undefined ? null : nullableStringField(record, 'expenseId', status),
  };
}

function parseActivityChanges(
  record: Record<string, unknown> | null,
  status: number,
): Record<string, ActivityChange> | null {
  if (record === null) {
    return null;
  }
  const changes: Record<string, ActivityChange> = {};
  for (const [field, value] of Object.entries(record)) {
    if (!isRecord(value) || !('from' in value) || !('to' in value)) {
      throw malformed(status);
    }
    changes[field] = { from: value.from, to: value.to };
  }
  return changes;
}

function parseActivityEntry(record: Record<string, unknown>, status: number): ActivityEntry {
  const entityType = stringField(record, 'entityType', status);
  if (entityType !== 'expense' && entityType !== 'settlement') {
    throw malformed(status);
  }
  const action = stringField(record, 'action', status);
  if (action !== 'created' && action !== 'updated' && action !== 'deleted') {
    throw malformed(status);
  }
  const snapshotRecord = nullableRecordField(record, 'snapshot', status);
  return {
    id: stringField(record, 'id', status),
    ledgerId: stringField(record, 'ledgerId', status),
    actorId: stringField(record, 'actorId', status),
    actorName: stringField(record, 'actorName', status),
    entityType,
    entityId: stringField(record, 'entityId', status),
    action,
    snapshot:
      snapshotRecord === null
        ? null
        : entityType === 'expense'
          ? parseExpenseSnapshot(snapshotRecord, status)
          : parseSettlementSnapshot(snapshotRecord, status),
    changes: parseActivityChanges(nullableRecordField(record, 'changes', status), status),
    createdAt: stringField(record, 'createdAt', status),
  };
}

function expensePayload(input: CreateExpenseInput): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    paidById: input.paidById,
    amountPaise: input.amountPaise,
    category: input.category,
    note: input.note,
    happenedOn: input.happenedOn,
  };
  if (input.participants) {
    payload.participants = input.participants;
  } else {
    payload.participantIds = input.participantIds ?? [];
  }
  if (input.recurring) {
    payload.recurring = input.recurring;
  }
  return payload;
}

export function createApiClient(deps: ApiClientDeps): KaesuApi {
  const fetchFn: FetchFn = deps.fetchFn ?? ((input, init) => fetch(input, init));
  const baseUrl = deps.baseUrl.replace(/\/+$/, '');

  async function request(
    path: string,
    init?: RequestInit,
    opts?: { idempotencyKey?: string },
  ): Promise<unknown> {
    const method = (init?.method ?? 'GET').toUpperCase();
    const idempotencyKey = opts?.idempotencyKey;
    if (idempotencyKey !== undefined && (!idempotencyKey.trim() || idempotencyKey.length > 128)) {
      throw new ApiClientError(400, 'Invalid Idempotency-Key.');
    }
    const retryable = method === 'GET' || idempotencyKey !== undefined;
    const retryDelays = deps.retryDelaysMs ?? [400, 1_200];
    const maxAttempts = retryable ? retryDelays.length + 1 : 1;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const token = await deps.getToken();
      const headers: Record<string, string> = { 'content-type': 'application/json' };
      if (token) {
        headers.authorization = `Bearer ${token}`;
      }
      if (idempotencyKey) {
        headers['idempotency-key'] = idempotencyKey;
      }

      const timeoutMs = deps.timeoutMs ?? 15_000;
      const controller = new AbortController();
      const timer = setTimeout(() => {
        controller.abort();
      }, timeoutMs);

      let response: Response;
      try {
        response = await fetchFn(`${baseUrl}${path}`, {
          ...init,
          headers,
          signal: controller.signal,
        });
      } catch {
        clearTimeout(timer);
        const error = controller.signal.aborted
          ? new ApiClientError(0, 'The server took too long to reply. Try again.')
          : new ApiClientError(
              0,
              'Could not reach the server. Check that the API is running and try again.',
            );
        if (attempt < maxAttempts - 1) {
          await sleep(retryDelays[attempt] ?? 0);
          continue;
        }
        throw error;
      }
      clearTimeout(timer);

      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const message =
          isRecord(body) && typeof body.error === 'string'
            ? body.error
            : fallbackMessage(response.status);
        const error = new ApiClientError(response.status, message);
        if (response.status >= 500 && attempt < maxAttempts - 1) {
          await sleep(retryDelays[attempt] ?? 0);
          continue;
        }
        throw error;
      }
      if (!isRecord(body)) {
        throw malformed(response.status);
      }
      return body;
    }
    throw malformed(0);
  }

  return {
    async previewAccountDeletion(): Promise<AccountDeletionPreview> {
      const body = (await request('/account-deletion')) as Record<string, unknown>;
      return {
        pending: booleanField(body, 'pending', 200),
        openBalances: recordsOf(arrayField(body, 'openBalances', 200), 200).map((ledger) => ({
          id: stringField(ledger, 'id', 200),
          name: stringField(ledger, 'name', 200),
          netPaise: numberField(ledger, 'netPaise', 200),
        })),
        ledgers: recordsOf(arrayField(body, 'ledgers', 200), 200).map((ledger) => ({
          id: stringField(ledger, 'id', 200),
          name: stringField(ledger, 'name', 200),
          hasOtherMembers: booleanField(ledger, 'hasOtherMembers', 200),
          successors: recordsOf(arrayField(ledger, 'successors', 200), 200).map((member) => ({
            id: stringField(member, 'id', 200),
            name: stringField(member, 'name', 200),
          })),
        })),
      };
    },

    async deleteAccount(transfers: { ledgerId: string; successorId: string }[]): Promise<void> {
      const body = (await request('/account-deletion', {
        method: 'POST',
        body: JSON.stringify({ transfers }),
      })) as Record<string, unknown>;
      if (!booleanField(body, 'pending', 202)) throw malformed(202);
    },

    async syncUser(): Promise<SyncedUser> {
      const body = await request('/auth/sync', { method: 'POST' });
      return parseSyncedUser(body as Record<string, unknown>, 200);
    },

    async setMyUpiId(upiId: string): Promise<SyncedUser> {
      const body = await request('/auth/upi-id', {
        method: 'PUT',
        body: JSON.stringify({ upiId }),
      });
      return parseSyncedUser(body as Record<string, unknown>, 200);
    },

    async listLedgers(): Promise<LedgerSummary[]> {
      const body = await request('/ledgers');
      const record = body as Record<string, unknown>;
      return recordsOf(arrayField(record, 'ledgers', 200), 200).map((ledger) => ({
        id: stringField(ledger, 'id', 200),
        name: stringField(ledger, 'name', 200),
        createdById:
          ledger.createdById === undefined ? null : nullableStringField(ledger, 'createdById', 200),
        status: membershipStatus(stringField(ledger, 'status', 200), 200),
        memberCount: numberField(ledger, 'memberCount', 200),
      }));
    },

    async deleteLedger(ledgerId: string): Promise<{ id: string }> {
      const body = await request(`/ledgers/${encodeURIComponent(ledgerId)}`, {
        method: 'DELETE',
      });
      const record = body as Record<string, unknown>;
      return { id: stringField(record, 'id', 200) };
    },

    async createLedger(name: string, idempotencyKey?: string): Promise<LedgerDetail> {
      const body = await request(
        '/ledgers',
        {
          method: 'POST',
          body: JSON.stringify({ name }),
        },
        { idempotencyKey },
      );
      const record = body as Record<string, unknown>;
      return {
        id: stringField(record, 'id', 201),
        name: stringField(record, 'name', 201),
        createdById: stringField(record, 'createdById', 201),
      };
    },

    async getLedger(ledgerId: string): Promise<{ ledger: LedgerDetail; members: LedgerMember[] }> {
      const body = await request(`/ledgers/${encodeURIComponent(ledgerId)}`);
      const record = body as Record<string, unknown>;
      const ledger = recordField(record, 'ledger', 200);
      return {
        ledger: {
          id: stringField(ledger, 'id', 200),
          name: stringField(ledger, 'name', 200),
          createdById: stringField(ledger, 'createdById', 200),
        },
        members: recordsOf(arrayField(record, 'members', 200), 200).map((member) => ({
          userId: stringField(member, 'userId', 200),
          name: stringField(member, 'name', 200),
          email: stringField(member, 'email', 200),
          upiId: nullableStringField(member, 'upiId', 200),
          status: membershipStatus(stringField(member, 'status', 200), 200),
        })),
      };
    },

    async markMemberFormer(ledgerId: string, memberId: string): Promise<{ userId: string }> {
      const body = await request(
        `/ledgers/${encodeURIComponent(ledgerId)}/members/${encodeURIComponent(memberId)}`,
        { method: 'PATCH', body: JSON.stringify({ status: 'former' }) },
      );
      const record = body as Record<string, unknown>;
      return { userId: stringField(record, 'userId', 200) };
    },

    async getBalances(ledgerId: string): Promise<LedgerBalances> {
      const body = await request(`/ledgers/${encodeURIComponent(ledgerId)}/balances`);
      const record = body as Record<string, unknown>;
      return {
        positions: recordsOf(arrayField(record, 'positions', 200), 200).map((position) => ({
          userId: stringField(position, 'userId', 200),
          name: stringField(position, 'name', 200),
          status: membershipStatus(stringField(position, 'status', 200), 200),
          isFormer: booleanField(position, 'isFormer', 200),
          netPaise: numberField(position, 'netPaise', 200),
        })),
        transfers: recordsOf(arrayField(record, 'transfers', 200), 200).map((transfer) => ({
          fromUserId: stringField(transfer, 'fromUserId', 200),
          toUserId: stringField(transfer, 'toUserId', 200),
          amountPaise: numberField(transfer, 'amountPaise', 200),
        })),
      };
    },

    async createInvite(ledgerId: string): Promise<CreatedInvite> {
      const body = await request(`/ledgers/${encodeURIComponent(ledgerId)}/invites`, {
        method: 'POST',
      });
      const record = body as Record<string, unknown>;
      return {
        id: stringField(record, 'id', 201),
        code: stringField(record, 'code', 201),
        url: stringField(record, 'url', 201),
        expiresAt: stringField(record, 'expiresAt', 201),
      };
    },

    async listInvites(ledgerId: string): Promise<LedgerInvite[]> {
      const body = await request(`/ledgers/${encodeURIComponent(ledgerId)}/invites`);
      const record = body as Record<string, unknown>;
      return recordsOf(arrayField(record, 'invites', 200), 200).map((invite) => ({
        id: stringField(invite, 'id', 200),
        code: stringField(invite, 'code', 200),
        url: stringField(invite, 'url', 200),
        createdById: stringField(invite, 'createdById', 200),
        createdByName: stringField(invite, 'createdByName', 200),
        createdAt: stringField(invite, 'createdAt', 200),
        expiresAt: nullableStringField(invite, 'expiresAt', 200),
      }));
    },

    async revokeInvite(ledgerId: string, inviteId: string): Promise<{ id: string }> {
      const body = await request(
        `/ledgers/${encodeURIComponent(ledgerId)}/invites/${encodeURIComponent(inviteId)}/revoke`,
        { method: 'POST' },
      );
      const record = body as Record<string, unknown>;
      return { id: stringField(record, 'id', 200) };
    },

    async acceptInvite(code: string, idempotencyKey?: string): Promise<JoinedLedger> {
      const body = await request(
        '/invites/accept',
        {
          method: 'POST',
          body: JSON.stringify({ code }),
        },
        { idempotencyKey },
      );
      const record = body as Record<string, unknown>;
      const ledger = recordField(record, 'ledger', 201);
      return {
        id: stringField(ledger, 'id', 201),
        name: stringField(ledger, 'name', 201),
      };
    },

    async createExpense(
      ledgerId: string,
      input: CreateExpenseInput,
      idempotencyKey?: string,
    ): Promise<{ id: string }> {
      const body = await request(
        `/ledgers/${encodeURIComponent(ledgerId)}/expenses`,
        {
          method: 'POST',
          body: JSON.stringify(expensePayload(input)),
        },
        { idempotencyKey },
      );
      const record = body as Record<string, unknown>;
      return { id: stringField(record, 'id', 201) };
    },

    async updateExpense(
      ledgerId: string,
      expenseId: string,
      input: CreateExpenseInput,
    ): Promise<{ id: string }> {
      const path = `/ledgers/${encodeURIComponent(ledgerId)}/expenses/${encodeURIComponent(expenseId)}`;
      const body = await request(path, {
        method: 'PUT',
        body: JSON.stringify(expensePayload(input)),
      });
      const record = body as Record<string, unknown>;
      return { id: stringField(record, 'id', 200) };
    },

    async deleteExpense(ledgerId: string, expenseId: string): Promise<{ id: string }> {
      const path = `/ledgers/${encodeURIComponent(ledgerId)}/expenses/${encodeURIComponent(expenseId)}`;
      const body = await request(path, { method: 'DELETE' });
      const record = body as Record<string, unknown>;
      return { id: stringField(record, 'id', 200) };
    },

    async restoreExpense(
      ledgerId: string,
      expenseId: string,
      idempotencyKey = newIdempotencyKey(),
    ): Promise<{ id: string }> {
      const path = `/ledgers/${encodeURIComponent(ledgerId)}/expenses/${encodeURIComponent(expenseId)}/restore`;
      const body = await request(path, { method: 'POST' }, { idempotencyKey });
      const record = body as Record<string, unknown>;
      return { id: stringField(record, 'id', 200) };
    },

    async createSettlement(
      ledgerId: string,
      input: CreateSettlementInput,
      idempotencyKey?: string,
    ): Promise<{ id: string }> {
      const body = await request(
        `/ledgers/${encodeURIComponent(ledgerId)}/settlements`,
        {
          method: 'POST',
          body: JSON.stringify(input),
        },
        { idempotencyKey },
      );
      const record = body as Record<string, unknown>;
      return { id: stringField(record, 'id', 201) };
    },

    async updateSettlement(
      ledgerId: string,
      settlementId: string,
      input: CreateSettlementInput,
    ): Promise<{ id: string }> {
      const path = `/ledgers/${encodeURIComponent(ledgerId)}/settlements/${encodeURIComponent(settlementId)}`;
      const body = await request(path, {
        method: 'PUT',
        body: JSON.stringify(input),
      });
      const record = body as Record<string, unknown>;
      return { id: stringField(record, 'id', 200) };
    },

    async deleteSettlement(ledgerId: string, settlementId: string): Promise<{ id: string }> {
      const path = `/ledgers/${encodeURIComponent(ledgerId)}/settlements/${encodeURIComponent(settlementId)}`;
      const body = await request(path, { method: 'DELETE' });
      const record = body as Record<string, unknown>;
      return { id: stringField(record, 'id', 200) };
    },

    async getSettlements(ledgerId: string): Promise<Settlement[]> {
      const body = await request(`/ledgers/${encodeURIComponent(ledgerId)}/settlements`);
      const record = body as Record<string, unknown>;
      return recordsOf(arrayField(record, 'settlements', 200), 200).map((settlement) => ({
        id: stringField(settlement, 'id', 200),
        ledgerId: stringField(settlement, 'ledgerId', 200),
        fromUserId: stringField(settlement, 'fromUserId', 200),
        toUserId: stringField(settlement, 'toUserId', 200),
        fromUserName: stringField(settlement, 'fromUserName', 200),
        toUserName: stringField(settlement, 'toUserName', 200),
        amountPaise: numberField(settlement, 'amountPaise', 200),
        paidOn: stringField(settlement, 'paidOn', 200),
        note: stringField(settlement, 'note', 200),
        utr: nullableStringField(settlement, 'utr', 200),
        expenseId:
          settlement.expenseId === undefined
            ? null
            : nullableStringField(settlement, 'expenseId', 200),
      }));
    },

    async getActivity(ledgerId: string): Promise<ActivityEntry[]> {
      const body = await request(`/ledgers/${encodeURIComponent(ledgerId)}/activity`);
      const record = body as Record<string, unknown>;
      return recordsOf(arrayField(record, 'activity', 200), 200).map((entry) =>
        parseActivityEntry(entry, 200),
      );
    },

    async getExpenses(ledgerId: string): Promise<Expense[]> {
      const body = await request(`/ledgers/${encodeURIComponent(ledgerId)}/expenses`);
      const record = body as Record<string, unknown>;
      return recordsOf(arrayField(record, 'expenses', 200), 200).map((expense) => ({
        id: stringField(expense, 'id', 200),
        ledgerId: stringField(expense, 'ledgerId', 200),
        paidById: stringField(expense, 'paidById', 200),
        paidByName: stringField(expense, 'paidByName', 200),
        participantIds: stringArrayField(expense, 'participantIds', 200),
        participants: recordsOf(arrayField(expense, 'participants', 200), 200).map(
          (participant) => ({
            userId: stringField(participant, 'userId', 200),
            sharePaise: numberField(participant, 'sharePaise', 200),
          }),
        ),
        amountPaise: numberField(expense, 'amountPaise', 200),
        category: stringField(expense, 'category', 200),
        note: stringField(expense, 'note', 200),
        happenedOn: stringField(expense, 'happenedOn', 200),
      }));
    },

    async listTemplates(ledgerId: string): Promise<RecurringTemplate[]> {
      const body = await request(`/ledgers/${encodeURIComponent(ledgerId)}/templates`);
      const record = body as Record<string, unknown>;
      return recordsOf(arrayField(record, 'templates', 200), 200).map((template) =>
        parseRecurringTemplate(template, 200),
      );
    },

    async createTemplate(
      ledgerId: string,
      input: TemplateInput,
      idempotencyKey?: string,
    ): Promise<{ id: string }> {
      const body = await request(
        `/ledgers/${encodeURIComponent(ledgerId)}/templates`,
        {
          method: 'POST',
          body: JSON.stringify(input),
        },
        { idempotencyKey },
      );
      const record = body as Record<string, unknown>;
      return { id: stringField(record, 'id', 201) };
    },

    async updateTemplate(
      ledgerId: string,
      templateId: string,
      input: TemplateInput,
    ): Promise<{ id: string }> {
      const path = `/ledgers/${encodeURIComponent(ledgerId)}/templates/${encodeURIComponent(templateId)}`;
      const body = await request(path, {
        method: 'PUT',
        body: JSON.stringify(input),
      });
      const record = body as Record<string, unknown>;
      return { id: stringField(record, 'id', 200) };
    },

    async pauseTemplate(
      ledgerId: string,
      templateId: string,
    ): Promise<{ id: string; paused: boolean }> {
      const path = `/ledgers/${encodeURIComponent(ledgerId)}/templates/${encodeURIComponent(templateId)}/pause`;
      const body = await request(path, { method: 'POST' });
      const record = body as Record<string, unknown>;
      return { id: stringField(record, 'id', 200), paused: booleanField(record, 'paused', 200) };
    },

    async resumeTemplate(
      ledgerId: string,
      templateId: string,
    ): Promise<{ id: string; paused: boolean }> {
      const path = `/ledgers/${encodeURIComponent(ledgerId)}/templates/${encodeURIComponent(templateId)}/resume`;
      const body = await request(path, { method: 'POST' });
      const record = body as Record<string, unknown>;
      return { id: stringField(record, 'id', 200), paused: booleanField(record, 'paused', 200) };
    },

    async registerPushToken(token: string): Promise<{ token: string }> {
      const body = await request('/push-tokens', {
        method: 'POST',
        body: JSON.stringify({ token }),
      });
      const record = body as Record<string, unknown>;
      return { token: stringField(record, 'token', 200) };
    },

    async unregisterPushToken(token: string): Promise<{ token: string }> {
      const body = await request('/push-tokens', {
        method: 'DELETE',
        body: JSON.stringify({ token }),
      });
      const record = body as Record<string, unknown>;
      return { token: stringField(record, 'token', 200) };
    },
  };
}
