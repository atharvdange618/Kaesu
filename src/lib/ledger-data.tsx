import { useAuth } from '@clerk/expo';
import * as SecureStore from 'expo-secure-store';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Platform } from 'react-native';

import {
  ApiClientError,
  createApiClient,
  newIdempotencyKey,
  resolveApiBaseUrl,
  resolveLedgerSelection,
  type ActivityEntry,
  type Expense,
  type LedgerBalances,
  type LedgerDetail,
  type LedgerMember,
  type LedgerSummary,
  type RecurringTemplate,
  type Settlement,
  type SyncedUser,
} from '@/lib/api';

const apiBaseUrl = resolveApiBaseUrl(process.env.EXPO_PUBLIC_API_URL, Platform.OS);

const SELECTED_LEDGER_KEY = 'kaesu.selected-ledger-id';

/** Focus refetches inside this window reuse the in-memory data as-is. */
const STALE_TIME_MS = 30_000;

export interface TaggedExpense extends Expense {
  ledgerName: string;
}

export interface TaggedSettlement extends Settlement {
  ledgerName: string;
}

export interface TaggedActivity extends ActivityEntry {
  ledgerName: string;
}

export interface LedgerReadyData {
  syncedUser: SyncedUser;
  ledger: LedgerSummary;
  ledgers: LedgerSummary[];
  members: LedgerMember[];
  balances: LedgerBalances;
  expenses: Expense[];
  settlements: Settlement[];
  templates: RecurringTemplate[];
  allExpenses: TaggedExpense[];
  allSettlements: TaggedSettlement[];
  allActivity: TaggedActivity[];
}

export type LedgerLoadState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'no-ledger' }
  | { kind: 'ready'; data: LedgerReadyData };

interface LedgerDataContextValue {
  state: LedgerLoadState;
  refreshError: string | null;
  refreshing: boolean;
  /** Refetch unless the last load finished within the stale window. */
  refresh: () => void;
  /** Refetch now, ignoring the stale window. For pull-to-refresh and retries. */
  forceRefresh: () => void;
  retry: () => void;
  selectLedger: (ledgerId: string) => void;
  createLedger: (name: string) => Promise<void>;
  deleteLedger: (ledgerId: string) => Promise<void>;
}

const LedgerDataContext = createContext<LedgerDataContextValue | null>(null);

export function ledgerErrorMessage(error: unknown): string {
  if (error instanceof ApiClientError) {
    if (error.status === 401) {
      return 'Your session has expired. Sign out and sign in again.';
    }
    return error.message;
  }
  return 'Something went wrong while loading your ledger. Try again.';
}

export function LedgerDataProvider({ children }: { children: ReactNode }) {
  const { getToken, isSignedIn } = useAuth();

  const [state, setState] = useState<LedgerLoadState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [selectedOverride, setSelectedOverride] = useState<string | null>(null);
  const stateRef = useRef<LedgerLoadState>({ kind: 'loading' });
  const lastLoadedAtRef = useRef(0);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    if (!isSignedIn) {
      return;
    }
    let cancelled = false;

    const load = async (): Promise<void> => {
      const client = createApiClient({ baseUrl: apiBaseUrl, getToken });
      const syncedUser = await client.syncUser();
      const ledgers = await client.listLedgers();
      let storedId: string | null = null;
      try {
        storedId = await SecureStore.getItemAsync(SELECTED_LEDGER_KEY);
      } catch {
        storedId = null;
      }
      const selected = resolveLedgerSelection(ledgers, selectedOverride ?? storedId);
      if (!selected) {
        if (!cancelled) {
          lastLoadedAtRef.current = Date.now();
          setRefreshError(null);
          setState({ kind: 'no-ledger' });
        }
        return;
      }

      const nameById = new Map(ledgers.map((ledger) => [ledger.id, ledger.name]));
      const [
        detail,
        balances,
        currentExpenses,
        currentSettlements,
        currentActivity,
        currentTemplates,
        otherData,
      ] = await Promise.all([
        client.getLedger(selected.id),
        client.getBalances(selected.id),
        client.getExpenses(selected.id),
        client.getSettlements(selected.id),
        client.getActivity(selected.id),
        client.listTemplates(selected.id),
        Promise.all(
          ledgers
            .filter((ledger) => ledger.id !== selected.id)
            .map(async (ledger) => ({
              expenses: await client.getExpenses(ledger.id),
              settlements: await client.getSettlements(ledger.id),
              activity: await client.getActivity(ledger.id),
            })),
        ),
      ]);

      const taggedCurrent = currentExpenses.map((expense) => ({
        ...expense,
        ledgerName: selected.name,
      }));
      const taggedOthers = otherData.flatMap(({ expenses }) =>
        expenses.map((expense) => ({
          ...expense,
          ledgerName: nameById.get(expense.ledgerId) ?? selected.name,
        })),
      );
      const allExpenses = [...taggedCurrent, ...taggedOthers].sort((a, b) =>
        a.happenedOn < b.happenedOn ? 1 : a.happenedOn > b.happenedOn ? -1 : 0,
      );

      const taggedCurrentSettlements = currentSettlements.map((settlement) => ({
        ...settlement,
        ledgerName: selected.name,
      }));
      const taggedOtherSettlements = otherData.flatMap(({ settlements }) =>
        settlements.map((settlement) => ({
          ...settlement,
          ledgerName: nameById.get(settlement.ledgerId) ?? selected.name,
        })),
      );
      const allSettlements = [...taggedCurrentSettlements, ...taggedOtherSettlements].sort(
        (a, b) => (a.paidOn < b.paidOn ? 1 : a.paidOn > b.paidOn ? -1 : 0),
      );

      const taggedCurrentActivity = currentActivity.map((entry) => ({
        ...entry,
        ledgerName: selected.name,
      }));
      const taggedOtherActivity = otherData.flatMap(({ activity }) =>
        activity.map((entry) => ({
          ...entry,
          ledgerName: nameById.get(entry.ledgerId) ?? selected.name,
        })),
      );
      const allActivity = [...taggedCurrentActivity, ...taggedOtherActivity].sort((a, b) =>
        a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0,
      );

      if (!cancelled) {
        lastLoadedAtRef.current = Date.now();
        setRefreshError(null);
        setState({
          kind: 'ready',
          data: {
            syncedUser,
            ledger: selected,
            ledgers,
            members: detail.members,
            balances,
            expenses: currentExpenses,
            settlements: currentSettlements,
            templates: currentTemplates,
            allExpenses,
            allSettlements,
            allActivity,
          },
        });
      }
    };

    void load()
      .catch((error: unknown) => {
        if (cancelled) {
          return;
        }
        const message = ledgerErrorMessage(error);
        if (stateRef.current.kind === 'ready') {
          setRefreshError(message);
        } else {
          setState({ kind: 'error', message });
        }
      })
      .finally(() => {
        if (!cancelled) {
          setRefreshing(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [getToken, attempt, selectedOverride, isSignedIn]);

  const refresh = useCallback((): void => {
    const kind = stateRef.current.kind;
    if (
      (kind === 'ready' || kind === 'no-ledger') &&
      Date.now() - lastLoadedAtRef.current < STALE_TIME_MS
    ) {
      return;
    }
    setRefreshing(true);
    setAttempt((value) => value + 1);
  }, []);

  const forceRefresh = useCallback((): void => {
    lastLoadedAtRef.current = 0;
    setRefreshing(true);
    setAttempt((value) => value + 1);
  }, []);

  const retry = useCallback((): void => {
    if (stateRef.current.kind !== 'ready') {
      setState({ kind: 'loading' });
    }
    setAttempt((value) => value + 1);
  }, []);

  const selectLedger = useCallback((ledgerId: string): void => {
    void SecureStore.setItemAsync(SELECTED_LEDGER_KEY, ledgerId).catch((error: unknown) => {
      console.error('Saving the selected ledger failed', error);
    });
    setSelectedOverride(ledgerId);
    setRefreshError(null);
    setState({ kind: 'loading' });
    // Reload even when the notification points at the ledger already selected.
    setAttempt((value) => value + 1);
  }, []);

  const createLedger = useCallback(
    async (name: string): Promise<void> => {
      const client = createApiClient({ baseUrl: apiBaseUrl, getToken });
      const created: LedgerDetail = await client.createLedger(name, newIdempotencyKey());
      selectLedger(created.id);
    },
    [getToken, selectLedger],
  );

  const deleteLedger = useCallback(
    async (ledgerId: string): Promise<void> => {
      const client = createApiClient({ baseUrl: apiBaseUrl, getToken });
      await client.deleteLedger(ledgerId);
      setSelectedOverride((current) => (current === ledgerId ? null : current));
      setRefreshError(null);
      setState({ kind: 'loading' });
      setAttempt((value) => value + 1);
    },
    [getToken],
  );

  return (
    <LedgerDataContext.Provider
      value={{
        state,
        refreshError,
        refreshing,
        refresh,
        forceRefresh,
        retry,
        selectLedger,
        createLedger,
        deleteLedger,
      }}
    >
      {children}
    </LedgerDataContext.Provider>
  );
}

export function useLedgerData(): LedgerDataContextValue {
  const value = useContext(LedgerDataContext);
  if (!value) {
    throw new Error('useLedgerData must be used inside LedgerDataProvider.');
  }
  return value;
}
