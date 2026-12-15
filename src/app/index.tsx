import { useAuth, useClerk, useUser } from '@clerk/expo';
import * as SecureStore from 'expo-secure-store';
import { Redirect, useRouter, type Href } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { colors, fontSize, radius, spacing } from '@/constants/theme';
import {
  ApiClientError,
  createApiClient,
  resolveApiBaseUrl,
  resolveLedgerSelection,
  type CreatedInvite,
  type Expense,
  type LedgerBalances,
  type LedgerMember,
  type LedgerSummary,
} from '@/lib/api';
import { labelOfCategory } from '@/lib/categories';
import { formatDateLabel, formatPaise } from '@/lib/format';

interface HomeData {
  ledger: LedgerSummary;
  ledgers: LedgerSummary[];
  members: LedgerMember[];
  balances: LedgerBalances;
  expenses: Expense[];
}

type LoadState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'no-ledger' }
  | { kind: 'ready'; data: HomeData };

const apiBaseUrl = resolveApiBaseUrl(process.env.EXPO_PUBLIC_API_URL, Platform.OS);

const SELECTED_LEDGER_KEY = 'kaesu.selected-ledger-id';

function loadErrorMessage(error: unknown): string {
  if (error instanceof ApiClientError) {
    if (error.status === 401) {
      return 'Your session has expired. Sign out and sign in again.';
    }
    return error.message;
  }
  return 'Something went wrong while loading your ledger. Try again.';
}

export default function Index() {
  const { isLoaded, isSignedIn } = useAuth();

  if (!isLoaded) {
    return (
      <View style={[styles.screen, styles.centered]}>
        <ActivityIndicator accessibilityLabel="Loading Kaesu" color={colors.accent} />
        <Text style={styles.mutedText}>Loading Kaesu…</Text>
      </View>
    );
  }

  if (!isSignedIn) {
    return <Redirect href="/sign-in" />;
  }

  return <HomeScreen />;
}

function HomeScreen() {
  const router = useRouter();
  const { getToken } = useAuth();
  const { user } = useUser();
  const { signOut } = useClerk();

  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const stateRef = useRef<LoadState>({ kind: 'loading' });

  useEffect(() => {
    stateRef.current = state;
  }, [state]);
  const [newLedgerName, setNewLedgerName] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [invite, setInvite] = useState<CreatedInvite | null>(null);
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [selectedOverride, setSelectedOverride] = useState<string | null>(null);
  const [showPicker, setShowPicker] = useState(false);
  const [pickerName, setPickerName] = useState('');
  const [pickerCreating, setPickerCreating] = useState(false);
  const [pickerError, setPickerError] = useState<string | null>(null);

  const currentUserId = user?.id ?? '';

  useEffect(() => {
    let cancelled = false;

    const load = async (): Promise<void> => {
      const client = createApiClient({ baseUrl: apiBaseUrl, getToken });
      await client.syncUser();
      const ledgers = await client.listLedgers();
      let storedId: string | null = null;
      try {
        storedId = await SecureStore.getItemAsync(SELECTED_LEDGER_KEY);
      } catch {
        storedId = null;
      }
      const first = resolveLedgerSelection(ledgers, selectedOverride ?? storedId);
      if (!first) {
        if (!cancelled) {
          setRefreshError(null);
          setState({ kind: 'no-ledger' });
        }
        return;
      }
      const [detail, balances, expenses] = await Promise.all([
        client.getLedger(first.id),
        client.getBalances(first.id),
        client.getExpenses(first.id),
      ]);
      if (!cancelled) {
        setRefreshError(null);
        setState({
          kind: 'ready',
          data: {
            ledger: first,
            ledgers,
            members: detail.members,
            balances,
            expenses,
          },
        });
      }
    };

    void load()
      .catch((error: unknown) => {
        if (cancelled) {
          return;
        }
        const message = loadErrorMessage(error);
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
  }, [getToken, attempt, selectedOverride]);

  const handleCreateLedger = async (): Promise<void> => {
    const name = newLedgerName.trim();
    if (!name) {
      setCreateError('Give the ledger a name first.');
      return;
    }
    setCreateError(null);
    setCreating(true);
    try {
      const client = createApiClient({ baseUrl: apiBaseUrl, getToken });
      await client.createLedger(name);
      setNewLedgerName('');
      setAttempt((value) => value + 1);
    } catch (error) {
      setCreateError(loadErrorMessage(error));
    } finally {
      setCreating(false);
    }
  };

  const handleCreateInvite = async (ledgerId: string): Promise<void> => {
    setInviteError(null);
    setInviteBusy(true);
    try {
      const client = createApiClient({ baseUrl: apiBaseUrl, getToken });
      const created = await client.createInvite(ledgerId);
      setInvite(created);
    } catch (error) {
      setInviteError(loadErrorMessage(error));
    } finally {
      setInviteBusy(false);
    }
  };

  const handleShareInvite = (): void => {
    if (!invite) {
      return;
    }
    void Share.share({ title: 'Join my Kaesu ledger', message: invite.url }).catch(
      (error: unknown) => {
        console.error('Share failed', error);
      },
    );
  };

  const persistSelectedLedger = (ledgerId: string): void => {
    void SecureStore.setItemAsync(SELECTED_LEDGER_KEY, ledgerId).catch((error: unknown) => {
      console.error('Saving the selected ledger failed', error);
    });
  };

  const handleSwitchLedger = (ledgerId: string): void => {
    persistSelectedLedger(ledgerId);
    setSelectedOverride(ledgerId);
    setShowPicker(false);
    setInvite(null);
    setInviteError(null);
    setState({ kind: 'loading' });
  };

  const handleCreateInPicker = async (): Promise<void> => {
    const name = pickerName.trim();
    if (!name) {
      setPickerError('Give the ledger a name first.');
      return;
    }
    setPickerError(null);
    setPickerCreating(true);
    try {
      const client = createApiClient({ baseUrl: apiBaseUrl, getToken });
      const created = await client.createLedger(name);
      persistSelectedLedger(created.id);
      setPickerName('');
      setSelectedOverride(created.id);
      setShowPicker(false);
      setInvite(null);
      setInviteError(null);
      setState({ kind: 'loading' });
    } catch (error) {
      setPickerError(loadErrorMessage(error));
    } finally {
      setPickerCreating(false);
    }
  };

  const handleSignOut = (): void => {
    void signOut().catch((error: unknown) => {
      console.error('Sign out failed', error);
    });
  };

  const handleRefresh = (): void => {
    setRefreshing(true);
    setAttempt((value) => value + 1);
  };

  if (state.kind === 'loading') {
    return (
      <View style={[styles.screen, styles.centered]}>
        <ActivityIndicator accessibilityLabel="Loading your ledger" color={colors.accent} />
        <Text style={styles.mutedText}>Loading your ledger…</Text>
      </View>
    );
  }

  if (state.kind === 'error') {
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <HeaderRow onSignOut={handleSignOut} ledgerName="Kaesu" memberCount={null} />
        <View style={styles.card}>
          <Text style={styles.cardText}>{state.message}</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Retry loading your ledger"
          onPress={() => {
            setState({ kind: 'loading' });
            setAttempt((value) => value + 1);
          }}
          style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
        >
          <Text style={styles.primaryButtonText}>Try again</Text>
        </Pressable>
      </ScrollView>
    );
  }

  if (state.kind === 'no-ledger') {
    return (
      <ScrollView
        style={styles.screen}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <HeaderRow onSignOut={handleSignOut} ledgerName="Kaesu" memberCount={null} />
        <View style={styles.section}>
          <Text style={styles.heading}>Create your first ledger</Text>
          <Text style={styles.mutedText}>
            One ledger per home or friend group. You can invite people after you create it.
          </Text>
          <Text style={styles.fieldLabel}>Ledger name</Text>
          <TextInput
            accessibilityLabel="Ledger name"
            editable={!creating}
            onChangeText={setNewLedgerName}
            placeholder="Flat 402"
            placeholderTextColor={colors.inkMuted}
            style={styles.input}
            value={newLedgerName}
          />
          {createError ? (
            <Text accessibilityRole="alert" style={styles.errorText}>
              {createError}
            </Text>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Create ledger"
            disabled={creating}
            onPress={() => void handleCreateLedger()}
            style={({ pressed }) => [
              styles.primaryButton,
              pressed && styles.pressed,
              creating && styles.busyButton,
            ]}
          >
            <Text style={styles.primaryButtonText}>{creating ? 'Creating…' : 'Create ledger'}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Join a ledger with a code"
            hitSlop={8}
            onPress={() => router.push('/join')}
            style={styles.signOutButton}
          >
            <Text style={styles.signOutText}>Join a ledger with a code</Text>
          </Pressable>
        </View>
      </ScrollView>
    );
  }

  const { data } = state;
  const nameById = new Map(data.members.map((member) => [member.userId, member.name]));
  const nameOf = (userId: string): string =>
    nameById.get(userId) ??
    data.balances.positions.find((p) => p.userId === userId)?.name ??
    userId;
  const labelOf = (userId: string): string => (userId === currentUserId ? 'You' : nameOf(userId));

  const myPosition = data.balances.positions.find((position) => position.userId === currentUserId);
  const myNet = myPosition?.netPaise ?? 0;
  const myStatus = data.members.find((member) => member.userId === currentUserId)?.status;
  const summaryLabel = myNet > 0 ? "You're owed" : myNet < 0 ? 'You owe' : 'All settled up';
  const summaryColor = myNet > 0 ? colors.owedToYou : myNet < 0 ? colors.youOwe : colors.ink;

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={handleRefresh}
          tintColor={colors.accent}
          colors={[colors.accent]}
        />
      }
    >
      <HeaderRow
        onSignOut={handleSignOut}
        ledgerName={data.ledger.name}
        memberCount={data.members.length}
        inviteBusy={inviteBusy}
        onInvite={myStatus === 'active' ? () => void handleCreateInvite(data.ledger.id) : undefined}
        onSwitchLedger={() => setShowPicker((value) => !value)}
      />

      {showPicker ? (
        <View style={styles.pickerCard}>
          <Text style={styles.heading}>Your ledgers</Text>
          {data.ledgers.map((summary) => {
            const isCurrent = summary.id === data.ledger.id;
            return (
              <Pressable
                key={summary.id}
                accessibilityRole="radio"
                accessibilityLabel={summary.name}
                accessibilityState={{ selected: isCurrent, checked: isCurrent }}
                onPress={() => handleSwitchLedger(summary.id)}
                style={({ pressed }) => [styles.ledgerRow, pressed && styles.pressed]}
              >
                <View style={styles.ledgerRowText}>
                  <Text style={styles.cardText}>{summary.name}</Text>
                  <Text style={styles.mutedText}>
                    {summary.memberCount} members
                    {summary.status === 'former' ? ' · Former member' : ''}
                  </Text>
                </View>
                {isCurrent ? <Text style={styles.currentText}>Current</Text> : null}
              </Pressable>
            );
          })}
          <Text style={styles.fieldLabel}>New ledger</Text>
          <TextInput
            accessibilityLabel="New ledger name"
            editable={!pickerCreating}
            onChangeText={setPickerName}
            placeholder="Weekend flat"
            placeholderTextColor={colors.inkMuted}
            style={styles.input}
            value={pickerName}
          />
          {pickerError ? (
            <Text accessibilityRole="alert" style={styles.errorText}>
              {pickerError}
            </Text>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Create and switch to new ledger"
            disabled={pickerCreating}
            onPress={() => void handleCreateInPicker()}
            style={({ pressed }) => [
              styles.primaryButton,
              pressed && styles.pressed,
              pickerCreating && styles.busyButton,
            ]}
          >
            <Text style={styles.primaryButtonText}>
              {pickerCreating ? 'Creating…' : 'Create and switch'}
            </Text>
          </Pressable>
        </View>
      ) : null}

      {inviteError ? (
        <Text accessibilityRole="alert" style={styles.errorText}>
          {inviteError}
        </Text>
      ) : null}

      {refreshError ? (
        <View style={styles.card}>
          <Text accessibilityRole="alert" style={[styles.cardText, styles.errorText]}>
            {refreshError}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Retry loading your ledger"
            hitSlop={8}
            onPress={handleRefresh}
            style={styles.signOutButton}
          >
            <Text style={styles.signOutText}>Try again</Text>
          </Pressable>
        </View>
      ) : null}

      {myStatus === 'former' ? (
        <View style={styles.card}>
          <Text style={styles.cardText}>
            You are a former member of this ledger. You can see balances and settle up, but you
            cannot add expenses or invite people.
          </Text>
        </View>
      ) : null}

      {myStatus === 'active' ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add an expense"
          onPress={() => router.push(`/expenses/new?ledgerId=${data.ledger.id}` as Href)}
          style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
        >
          <Text style={styles.primaryButtonText}>Add expense</Text>
        </Pressable>
      ) : null}

      {invite ? (
        <View style={styles.inviteCard}>
          <Text style={styles.inviteHeading}>Invite link ready</Text>
          <Text selectable style={styles.inviteUrl}>
            {invite.url}
          </Text>
          <Text style={styles.mutedText}>Anyone with this link can join {data.ledger.name}.</Text>
          <View style={styles.inviteActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Share invite link"
              onPress={handleShareInvite}
              style={({ pressed }) => [
                styles.primaryButton,
                styles.inviteAction,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.primaryButtonText}>Share link</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Done with invite link"
              onPress={() => setInvite(null)}
              style={({ pressed }) => [
                styles.secondaryButton,
                styles.inviteAction,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.secondaryButtonText}>Done</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      <View style={styles.summaryCard}>
        <Text style={styles.summaryLabel}>{summaryLabel}</Text>
        {myNet !== 0 ? (
          <Text style={[styles.summaryAmount, { color: summaryColor }]}>{formatPaise(myNet)}</Text>
        ) : null}
        <Text style={styles.summaryCaption}>
          Balances update as expenses and settlements are logged.
        </Text>
      </View>

      <View style={styles.section}>
        <Text style={styles.heading}>Who pays whom</Text>
        {data.balances.transfers.length === 0 ? (
          <View style={styles.card}>
            <Text style={styles.cardText}>
              {data.expenses.length === 0
                ? 'No balances yet. Balances appear once the first expense is logged.'
                : 'Nobody owes anybody. All settled up.'}
            </Text>
          </View>
        ) : (
          data.balances.transfers.map((transfer) => {
            const isToMe = transfer.toUserId === currentUserId;
            const isFromMe = transfer.fromUserId === currentUserId;
            const amountColor = isToMe ? colors.owedToYou : isFromMe ? colors.youOwe : colors.ink;
            return (
              <View key={`${transfer.fromUserId}-${transfer.toUserId}`} style={styles.card}>
                <Text style={styles.cardText}>
                  {labelOf(transfer.fromUserId)} pays {labelOf(transfer.toUserId).toLowerCase()}
                </Text>
                <View style={styles.transferRight}>
                  <Text style={[styles.cardAmount, { color: amountColor }]}>
                    {formatPaise(transfer.amountPaise)}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Settle ${formatPaise(transfer.amountPaise)} from ${nameOf(transfer.fromUserId)} to ${nameOf(transfer.toUserId)}`}
                    hitSlop={4}
                    onPress={() =>
                      router.push(
                        `/settlements/new?ledgerId=${encodeURIComponent(data.ledger.id)}&fromId=${encodeURIComponent(transfer.fromUserId)}&toId=${encodeURIComponent(transfer.toUserId)}&amountPaise=${transfer.amountPaise}` as Href,
                      )
                    }
                    style={({ pressed }) => [styles.settleButton, pressed && styles.pressed]}
                  >
                    <Text style={styles.settleButtonText}>Settle</Text>
                  </Pressable>
                </View>
              </View>
            );
          })
        )}
      </View>

      <View style={styles.section}>
        <Text style={styles.heading}>Recent activity</Text>
        {data.expenses.length === 0 ? (
          <View style={styles.card}>
            <Text style={styles.cardText}>
              {myStatus === 'former'
                ? 'No expenses yet in this ledger.'
                : 'No expenses yet. Log the first shared bill when money moves.'}
            </Text>
          </View>
        ) : (
          data.expenses.map((expense) => {
            const payerLabel =
              expense.paidById === currentUserId
                ? 'You'
                : expense.paidByName.trim()
                  ? expense.paidByName
                  : labelOf(expense.paidById);
            return (
              <View key={expense.id} style={styles.expenseCard}>
                <View style={styles.chip}>
                  <Text style={styles.chipText}>{labelOfCategory(expense.category)}</Text>
                </View>
                <View style={styles.expenseRow}>
                  <View style={styles.expenseMain}>
                    <Text style={styles.expenseNote}>
                      {expense.note.trim() ? expense.note : labelOfCategory(expense.category)}
                    </Text>
                    <Text style={styles.expenseMeta}>
                      Paid by {payerLabel} · shared by{' '}
                      {expense.participantIds.map(labelOf).join(', ')} ·{' '}
                      {formatDateLabel(expense.happenedOn)}
                    </Text>
                  </View>
                  <Text style={styles.expenseAmount}>{formatPaise(expense.amountPaise)}</Text>
                </View>
              </View>
            );
          })
        )}
      </View>
    </ScrollView>
  );
}

function HeaderRow({
  ledgerName,
  memberCount,
  onSignOut,
  onInvite,
  inviteBusy = false,
  onSwitchLedger,
}: {
  ledgerName: string;
  memberCount: number | null;
  onSignOut: () => void;
  onInvite?: () => void;
  inviteBusy?: boolean;
  onSwitchLedger?: () => void;
}) {
  return (
    <View style={styles.headerRow}>
      <View style={styles.headerText}>
        <Text style={styles.title}>Kaesu</Text>
        <Text style={styles.subtitle}>
          {memberCount === null ? ledgerName : `${ledgerName} · ${memberCount} members · INR`}
        </Text>
      </View>
      <View style={styles.headerActions}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Sign out"
          hitSlop={8}
          onPress={onSignOut}
          style={styles.signOutButton}
        >
          <Text style={styles.signOutText}>Sign out</Text>
        </Pressable>
        {onInvite ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Invite a member"
            disabled={inviteBusy}
            hitSlop={8}
            onPress={onInvite}
            style={[styles.signOutButton, inviteBusy && styles.busyButton]}
          >
            <Text style={styles.signOutText}>{inviteBusy ? 'Creating link…' : 'Invite'}</Text>
          </Pressable>
        ) : null}
        {onSwitchLedger ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Switch ledger"
            hitSlop={8}
            onPress={onSwitchLedger}
            style={styles.signOutButton}
          >
            <Text style={styles.signOutText}>Switch</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    backgroundColor: colors.background,
    flex: 1,
  },
  centered: {
    alignItems: 'center',
    gap: spacing.md,
    justifyContent: 'center',
    padding: spacing.md,
  },
  content: {
    gap: spacing.lg,
    padding: spacing.md,
  },
  headerRow: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  headerText: {
    flexShrink: 1,
    gap: spacing.xs,
  },
  title: {
    color: colors.ink,
    fontSize: fontSize.title,
    fontWeight: '700',
  },
  subtitle: {
    color: colors.inkMuted,
    fontSize: fontSize.body,
  },
  headerActions: {
    alignItems: 'flex-end',
  },
  signOutButton: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: spacing.sm,
  },
  pickerCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    gap: spacing.sm,
    padding: spacing.md,
  },
  ledgerRow: {
    alignItems: 'center',
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderRadius: radius.card,
    borderWidth: 1,
    flexDirection: 'row',
    gap: spacing.md,
    justifyContent: 'space-between',
    minHeight: 48,
    padding: spacing.md,
  },
  ledgerRowText: {
    flexShrink: 1,
    gap: spacing.xs,
  },
  currentText: {
    color: colors.accent,
    fontSize: fontSize.body,
    fontWeight: '700',
  },
  inviteCard: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderRadius: radius.card,
    borderWidth: 1,
    gap: spacing.sm,
    padding: spacing.md,
  },
  inviteHeading: {
    color: colors.ink,
    fontSize: fontSize.heading,
    fontWeight: '600',
  },
  inviteUrl: {
    color: colors.accent,
    fontSize: fontSize.body,
    fontWeight: '600',
  },
  inviteActions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  inviteAction: {
    flex: 1,
  },
  secondaryButton: {
    alignItems: 'center',
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderRadius: radius.card,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: spacing.md,
  },
  secondaryButtonText: {
    color: colors.ink,
    fontSize: fontSize.body,
    fontWeight: '700',
  },
  signOutText: {
    color: colors.accent,
    fontSize: fontSize.body,
    fontWeight: '600',
  },
  mutedText: {
    color: colors.inkMuted,
    fontSize: fontSize.body,
  },
  errorText: {
    color: colors.youOwe,
    fontSize: fontSize.body,
    fontWeight: '600',
  },
  summaryCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    gap: spacing.sm,
    padding: spacing.lg,
  },
  summaryLabel: {
    color: colors.accent,
    fontSize: fontSize.caption,
    fontWeight: '600',
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  summaryAmount: {
    fontSize: fontSize.amount,
    fontVariant: ['tabular-nums'],
    fontWeight: '700',
  },
  summaryCaption: {
    color: colors.inkMuted,
    fontSize: fontSize.caption,
  },
  section: {
    gap: spacing.sm,
  },
  heading: {
    color: colors.ink,
    fontSize: fontSize.heading,
    fontWeight: '600',
  },
  card: {
    alignItems: 'center',
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderRadius: radius.card,
    borderWidth: 1,
    flexDirection: 'row',
    gap: spacing.md,
    justifyContent: 'space-between',
    padding: spacing.md,
  },
  cardText: {
    color: colors.ink,
    flexShrink: 1,
    fontSize: fontSize.body,
  },
  cardAmount: {
    fontSize: fontSize.body,
    fontVariant: ['tabular-nums'],
    fontWeight: '700',
  },
  transferRight: {
    alignItems: 'flex-end',
    gap: spacing.xs,
  },
  settleButton: {
    alignItems: 'center',
    borderColor: colors.accent,
    borderRadius: radius.pill,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: spacing.md,
  },
  settleButtonText: {
    color: colors.accent,
    fontSize: fontSize.body,
    fontWeight: '700',
  },
  expenseCard: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderRadius: radius.card,
    borderWidth: 1,
    gap: spacing.sm,
    padding: spacing.md,
  },
  chip: {
    alignSelf: 'flex-start',
    backgroundColor: colors.butter,
    borderRadius: radius.chip,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  chipText: {
    color: colors.ink,
    fontSize: fontSize.caption,
    fontWeight: '600',
  },
  expenseRow: {
    flexDirection: 'row',
    gap: spacing.md,
    justifyContent: 'space-between',
  },
  expenseMain: {
    flexShrink: 1,
    gap: spacing.xs,
  },
  expenseNote: {
    color: colors.ink,
    fontSize: fontSize.body,
    fontWeight: '600',
  },
  expenseMeta: {
    color: colors.inkMuted,
    fontSize: fontSize.caption,
  },
  expenseAmount: {
    color: colors.ink,
    fontSize: fontSize.body,
    fontVariant: ['tabular-nums'],
    fontWeight: '700',
  },
  fieldLabel: {
    color: colors.ink,
    fontSize: fontSize.body,
    fontWeight: '600',
  },
  input: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderRadius: radius.card,
    borderWidth: 1,
    color: colors.ink,
    fontSize: fontSize.body,
    minHeight: 48,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  primaryButton: {
    alignItems: 'center',
    backgroundColor: colors.accent,
    borderRadius: radius.card,
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: spacing.md,
  },
  primaryButtonText: {
    color: colors.card,
    fontSize: fontSize.body,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.85,
  },
  busyButton: {
    opacity: 0.6,
  },
});
