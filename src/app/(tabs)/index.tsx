import { useAuth, useUser } from '@clerk/expo';
import { Redirect, useFocusEffect, useRouter, type Href } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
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

import { Avatar } from '@/components/Avatar';
import { ExpenseRow } from '@/components/ExpenseRow';
import { colors, fontSize, radius, spacing } from '@/constants/theme';
import { createApiClient, resolveApiBaseUrl, type CreatedInvite } from '@/lib/api';
import { ledgerErrorMessage, useLedgerData } from '@/lib/ledger-data';
import { formatPaise } from '@/lib/format';

const apiBaseUrl = resolveApiBaseUrl(process.env.EXPO_PUBLIC_API_URL, Platform.OS);

const RECENT_LIMIT = 5;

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

function clerkDisplayName(user: ReturnType<typeof useUser>['user']): string {
  if (!user) {
    return 'You';
  }
  return (
    user.fullName ??
    [user.firstName, user.lastName].filter(Boolean).join(' ') ??
    user.primaryEmailAddress?.emailAddress ??
    'You'
  );
}

function HomeScreen() {
  const router = useRouter();
  const { getToken } = useAuth();
  const { user } = useUser();
  const data = useLedgerData();

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [newLedgerName, setNewLedgerName] = useState('');
  const [creatingFirst, setCreatingFirst] = useState(false);
  const [createFirstError, setCreateFirstError] = useState<string | null>(null);
  const [drawerName, setDrawerName] = useState('');
  const [drawerCreating, setDrawerCreating] = useState(false);
  const [drawerError, setDrawerError] = useState<string | null>(null);
  const [invite, setInvite] = useState<CreatedInvite | null>(null);
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);

  const refreshData = data.refresh;
  const firstFocus = useRef(true);
  useFocusEffect(
    useCallback(() => {
      if (firstFocus.current) {
        firstFocus.current = false;
        return;
      }
      refreshData();
    }, [refreshData]),
  );

  const currentUserId = user?.id ?? '';
  const clerkName = clerkDisplayName(user);
  const clerkEmail = user?.primaryEmailAddress?.emailAddress ?? '';

  const handleCreateFirstLedger = async (): Promise<void> => {
    const name = newLedgerName.trim();
    if (!name) {
      setCreateFirstError('Give the ledger a name first.');
      return;
    }
    setCreateFirstError(null);
    setCreatingFirst(true);
    try {
      setNewLedgerName('');
      await data.createLedger(name);
    } catch (error) {
      setCreateFirstError(ledgerErrorMessage(error));
    } finally {
      setCreatingFirst(false);
    }
  };

  const handleCreateInDrawer = async (): Promise<void> => {
    const name = drawerName.trim();
    if (!name) {
      setDrawerError('Give the ledger a name first.');
      return;
    }
    setDrawerError(null);
    setDrawerCreating(true);
    try {
      setDrawerName('');
      await data.createLedger(name);
      setDrawerOpen(false);
    } catch (error) {
      setDrawerError(ledgerErrorMessage(error));
    } finally {
      setDrawerCreating(false);
    }
  };

  const handleCreateInvite = async (ledgerId: string): Promise<void> => {
    setInviteError(null);
    setInviteBusy(true);
    try {
      const client = createApiClient({ baseUrl: apiBaseUrl, getToken });
      const created = await client.createInvite(ledgerId);
      setInvite(created);
      setDrawerOpen(false);
    } catch (error) {
      console.error('Creating an invite failed', error);
      setInviteError(ledgerErrorMessage(error));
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

  if (data.state.kind === 'loading') {
    return (
      <View style={[styles.screen, styles.centered]}>
        <ActivityIndicator accessibilityLabel="Loading your ledger" color={colors.accent} />
        <Text style={styles.mutedText}>Loading your ledger…</Text>
      </View>
    );
  }

  if (data.state.kind === 'error') {
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <Text style={styles.brand}>Kaesu</Text>
        <View style={styles.card}>
          <Text style={styles.cardText}>{data.state.message}</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Retry loading your ledger"
          onPress={data.retry}
          style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
        >
          <Text style={styles.primaryButtonText}>Try again</Text>
        </Pressable>
      </ScrollView>
    );
  }

  if (data.state.kind === 'no-ledger') {
    return (
      <ScrollView
        style={styles.screen}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.brand}>Kaesu</Text>
        <View style={styles.section}>
          <Text style={styles.heading}>Create your first ledger</Text>
          <Text style={styles.mutedText}>
            One ledger per home or friend group. You can invite people after you create it.
          </Text>
          <Text style={styles.fieldLabel}>Ledger name</Text>
          <TextInput
            accessibilityLabel="Ledger name"
            editable={!creatingFirst}
            onChangeText={setNewLedgerName}
            placeholder="Flat 402"
            placeholderTextColor={colors.inkMuted}
            style={styles.input}
            value={newLedgerName}
          />
          {createFirstError ? (
            <Text accessibilityRole="alert" style={styles.errorText}>
              {createFirstError}
            </Text>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Create ledger"
            disabled={creatingFirst}
            onPress={() => void handleCreateFirstLedger()}
            style={({ pressed }) => [
              styles.primaryButton,
              pressed && styles.pressed,
              creatingFirst && styles.busyButton,
            ]}
          >
            <Text style={styles.primaryButtonText}>
              {creatingFirst ? 'Creating…' : 'Create ledger'}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Join a ledger with a code"
            hitSlop={8}
            onPress={() => router.push('/join')}
            style={styles.linkButton}
          >
            <Text style={styles.linkText}>Join a ledger with a code</Text>
          </Pressable>
        </View>
      </ScrollView>
    );
  }

  const { ledger, ledgers, members, balances, expenses } = data.state.data;

  const nameById = new Map(members.map((member) => [member.userId, member.name]));
  const nameOf = (userId: string): string =>
    nameById.get(userId) ??
    balances.positions.find((position) => position.userId === userId)?.name ??
    userId;
  const labelOf = (userId: string): string => (userId === currentUserId ? 'You' : nameOf(userId));

  const myPosition = balances.positions.find((position) => position.userId === currentUserId);
  const myNet = myPosition?.netPaise ?? 0;
  const myStatus = members.find((member) => member.userId === currentUserId)?.status;

  const largestTransfer = (direction: 'in' | 'out') =>
    balances.transfers
      .filter((transfer) =>
        direction === 'in'
          ? transfer.toUserId === currentUserId
          : transfer.fromUserId === currentUserId,
      )
      .sort((a, b) => b.amountPaise - a.amountPaise)[0];

  const heroCaption =
    myNet < 0
      ? `You owe ${nameOf(largestTransfer('out')?.toUserId ?? '')}`
      : myNet > 0
        ? `${nameOf(largestTransfer('in')?.fromUserId ?? '')} owes you`
        : expenses.length === 0
          ? 'No balances yet'
          : 'All settled up';
  const heroCaptionColor =
    myNet < 0 ? colors.youOwe : myNet > 0 ? colors.owedToYou : colors.inkMuted;

  const sharingLabel = (participantCount: number): string =>
    participantCount === members.length
      ? 'split all'
      : `split ${participantCount} of ${members.length}`;

  const payerLabelOf = (paidById: string, paidByName: string): string =>
    paidById === currentUserId ? 'You' : paidByName.trim() ? paidByName : labelOf(paidById);

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={data.refreshing}
            onRefresh={data.refresh}
            tintColor={colors.accent}
            colors={[colors.accent]}
          />
        }
      >
        <View style={styles.headerRow}>
          <View style={styles.headerLeft}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open ledger drawer"
              hitSlop={4}
              onPress={() => setDrawerOpen(true)}
              style={({ pressed }) => [styles.burgerButton, pressed && styles.pressed]}
            >
              <View style={styles.burgerCircle}>
                <View style={[styles.burgerBar, styles.burgerBarTop]} />
                <View style={styles.burgerBar} />
                <View style={[styles.burgerBar, styles.burgerBarBottom]} />
              </View>
            </Pressable>
            <View>
              <Text style={styles.brand}>Kaesu</Text>
              <Text style={styles.subtitle}>
                {ledger.name} · {members.length} members · INR
              </Text>
            </View>
          </View>
          <Avatar name={clerkName} tint="me" />
        </View>

        <View style={styles.hero}>
          <Text style={[styles.caption, { color: heroCaptionColor }]}>{heroCaption}</Text>
          {myNet !== 0 ? <Text style={styles.heroAmount}>{formatPaise(myNet)}</Text> : null}
          <Text style={styles.meta}>Balances update as expenses and settlements are logged.</Text>
        </View>

        {data.refreshError ? (
          <View style={[styles.card, styles.bannerRow]}>
            <Text accessibilityRole="alert" style={[styles.cardText, styles.errorText]}>
              {data.refreshError}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Retry loading your ledger"
              hitSlop={8}
              onPress={data.refresh}
              style={styles.linkButton}
            >
              <Text style={styles.linkText}>Try again</Text>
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

        {invite ? (
          <View style={styles.inviteCard}>
            <Text style={styles.inviteHeading}>Invite link ready</Text>
            <Text selectable style={styles.inviteUrl}>
              {invite.url}
            </Text>
            <Text style={styles.mutedText}>Anyone with this link can join {ledger.name}.</Text>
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

        <View style={styles.section}>
          <Text style={styles.caption}>Settle up</Text>
          {balances.transfers.length === 0 ? (
            <View style={styles.card}>
              <Text style={styles.cardText}>
                {expenses.length === 0
                  ? 'No balances yet. Balances appear once the first expense is logged.'
                  : 'Nobody owes anybody. All settled up.'}
              </Text>
            </View>
          ) : (
            balances.transfers.map((transfer) => {
              const counterpartyId =
                transfer.fromUserId === currentUserId ? transfer.toUserId : transfer.fromUserId;
              const settleLabel =
                transfer.fromUserId === currentUserId
                  ? `You pay ${nameOf(transfer.toUserId)}`
                  : `${nameOf(transfer.fromUserId)} pays ${labelOf(transfer.toUserId)}`;
              return (
                <View key={`${transfer.fromUserId}-${transfer.toUserId}`} style={styles.settleRow}>
                  <Avatar name={nameOf(counterpartyId)} />
                  <Text style={styles.settleLabel}>{settleLabel}</Text>
                  <Text style={styles.settleAmount}>{formatPaise(transfer.amountPaise)}</Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Settle ${formatPaise(transfer.amountPaise)} from ${nameOf(transfer.fromUserId)} to ${nameOf(transfer.toUserId)}`}
                    hitSlop={4}
                    onPress={() =>
                      router.push(
                        `/settlements/new?ledgerId=${encodeURIComponent(ledger.id)}&fromId=${encodeURIComponent(transfer.fromUserId)}&toId=${encodeURIComponent(transfer.toUserId)}&amountPaise=${transfer.amountPaise}` as Href,
                      )
                    }
                    style={({ pressed }) => [styles.settleButton, pressed && styles.pressed]}
                  >
                    <Text style={styles.settleButtonText}>Settle</Text>
                  </Pressable>
                </View>
              );
            })
          )}
        </View>

        <View style={styles.section}>
          <Text style={styles.caption}>Recent activity</Text>
          {expenses.length === 0 ? (
            <View style={styles.card}>
              <Text style={styles.cardText}>
                {myStatus === 'former'
                  ? 'No expenses yet in this ledger.'
                  : 'No expenses yet. Log the first shared bill when money moves.'}
              </Text>
            </View>
          ) : (
            expenses
              .slice(0, RECENT_LIMIT)
              .map((expense) => (
                <ExpenseRow
                  key={expense.id}
                  expense={expense}
                  payerLabel={payerLabelOf(expense.paidById, expense.paidByName)}
                  sharingLabel={sharingLabel(expense.participantIds.length)}
                  variant="dated"
                />
              ))
          )}
        </View>
      </ScrollView>

      {myStatus === 'active' && !drawerOpen ? (
        <View style={styles.footBar}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add an expense"
            onPress={() => router.push(`/expenses/new?ledgerId=${ledger.id}` as Href)}
            style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
          >
            <Text style={styles.primaryButtonText}>+ Add expense</Text>
          </Pressable>
        </View>
      ) : null}

      {drawerOpen ? (
        <View style={styles.drawerRoot}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close ledger drawer"
            onPress={() => setDrawerOpen(false)}
            style={styles.backdrop}
          />
          <View style={styles.drawerPanel}>
            <View style={styles.drawerUser}>
              <Avatar name={clerkName} size={42} tint="me" />
              <View style={styles.grow}>
                <Text style={styles.drawerUserName}>{clerkName}</Text>
                <Text style={styles.meta}>{clerkEmail}</Text>
              </View>
            </View>

            <Text style={[styles.caption, styles.drawerCaption]}>Your ledgers</Text>
            <View style={styles.drawerList}>
              {ledgers.map((summary) => {
                const isCurrent = summary.id === ledger.id;
                return (
                  <Pressable
                    key={summary.id}
                    accessibilityRole="radio"
                    accessibilityLabel={summary.name}
                    accessibilityState={{ selected: isCurrent, checked: isCurrent }}
                    onPress={() => {
                      if (!isCurrent) {
                        setInvite(null);
                        setInviteError(null);
                        data.selectLedger(summary.id);
                      }
                      setDrawerOpen(false);
                    }}
                    style={({ pressed }) => [
                      styles.drawerLedgerRow,
                      isCurrent ? styles.drawerLedgerCurrent : styles.drawerLedgerIdle,
                      pressed && styles.pressed,
                    ]}
                  >
                    <View style={styles.grow}>
                      <Text style={styles.drawerLedgerName}>{summary.name}</Text>
                      <Text style={styles.meta}>
                        {summary.memberCount} {summary.memberCount === 1 ? 'member' : 'members'}
                        {isCurrent ? ' · Current' : ''}
                        {summary.status === 'former' ? ' · Former member' : ''}
                      </Text>
                    </View>
                    {isCurrent ? (
                      <View style={styles.checkCircle}>
                        <Text style={styles.checkMark}>✓</Text>
                      </View>
                    ) : (
                      <Text style={styles.chevron}>›</Text>
                    )}
                  </Pressable>
                );
              })}
            </View>
            <Text style={styles.meta}>Tap a ledger to switch. Home reloads on it.</Text>

            {inviteError ? (
              <Text accessibilityRole="alert" style={[styles.errorText, styles.drawerInviteError]}>
                {inviteError}
              </Text>
            ) : null}
            {myStatus === 'active' ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Invite to ${ledger.name}`}
                disabled={inviteBusy}
                onPress={() => void handleCreateInvite(ledger.id)}
                style={({ pressed }) => [
                  styles.drawerInviteRow,
                  styles.drawerInviteRowTop,
                  pressed && styles.pressed,
                  inviteBusy && styles.busyButton,
                ]}
              >
                <Text style={styles.drawerInviteText}>
                  {inviteBusy ? 'Creating link…' : `Invite to ${ledger.name}`}
                </Text>
                <Text style={styles.chevron}>›</Text>
              </Pressable>
            ) : null}

            <View style={styles.drawerSpacer} />
            <View style={styles.drawerFooter}>
              <TextInput
                accessibilityLabel="New ledger name"
                editable={!drawerCreating}
                onChangeText={setDrawerName}
                placeholder="New ledger name"
                placeholderTextColor={colors.inkMuted}
                style={styles.input}
                value={drawerName}
              />
              {drawerError ? (
                <Text accessibilityRole="alert" style={styles.errorText}>
                  {drawerError}
                </Text>
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Create ledger"
                disabled={drawerCreating}
                onPress={() => void handleCreateInDrawer()}
                style={({ pressed }) => [
                  styles.outlinedButton,
                  pressed && styles.pressed,
                  drawerCreating && styles.busyButton,
                ]}
              >
                <Text style={styles.outlinedButtonText}>
                  {drawerCreating ? 'Creating…' : 'Create ledger'}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      ) : null}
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
    paddingBottom: spacing.lg,
  },
  brand: {
    color: colors.ink,
    fontSize: fontSize.title,
    fontWeight: '700',
  },
  subtitle: {
    color: colors.inkMuted,
    fontSize: fontSize.caption,
  },
  headerRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  headerLeft: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
  },
  burgerButton: {
    alignItems: 'center',
    height: 44,
    justifyContent: 'center',
    width: 44,
  },
  burgerCircle: {
    alignItems: 'center',
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderRadius: 19,
    borderWidth: 1,
    height: 38,
    justifyContent: 'center',
    width: 38,
  },
  burgerBar: {
    backgroundColor: colors.ink,
    height: 2,
    width: 16,
  },
  burgerBarTop: {
    marginBottom: 3,
  },
  burgerBarBottom: {
    marginTop: 3,
  },
  hero: {
    gap: spacing.xs,
    paddingHorizontal: spacing.xs,
  },
  caption: {
    color: colors.inkMuted,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  heroAmount: {
    color: colors.ink,
    fontSize: fontSize.amount,
    fontVariant: ['tabular-nums'],
    fontWeight: '700',
  },
  meta: {
    color: colors.inkMuted,
    fontSize: fontSize.caption,
    lineHeight: 17,
  },
  section: {
    gap: spacing.sm,
    paddingHorizontal: spacing.xs,
  },
  heading: {
    color: colors.ink,
    fontSize: fontSize.heading,
    fontWeight: '600',
  },
  mutedText: {
    color: colors.inkMuted,
    fontSize: fontSize.body,
  },
  fieldLabel: {
    color: colors.ink,
    fontSize: fontSize.body,
    fontWeight: '600',
  },
  errorText: {
    color: colors.youOwe,
    fontSize: fontSize.body,
    fontWeight: '600',
  },
  card: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderRadius: radius.card,
    borderWidth: 1,
    padding: spacing.md,
  },
  cardText: {
    color: colors.ink,
    flexShrink: 1,
    fontSize: fontSize.body,
  },
  bannerRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.md,
    justifyContent: 'space-between',
  },
  settleRow: {
    alignItems: 'center',
    borderTopColor: colors.border,
    borderTopWidth: 1,
    flexDirection: 'row',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
  },
  settleLabel: {
    color: colors.ink,
    flex: 1,
    fontSize: fontSize.body,
    fontWeight: '600',
  },
  settleAmount: {
    color: colors.ink,
    fontSize: fontSize.body,
    fontVariant: ['tabular-nums'],
    fontWeight: '700',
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
    fontSize: 13,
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
  outlinedButton: {
    alignItems: 'center',
    backgroundColor: 'transparent',
    borderColor: colors.accent,
    borderRadius: radius.card,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: spacing.md,
  },
  outlinedButtonText: {
    color: colors.accent,
    fontSize: fontSize.body,
    fontWeight: '700',
  },
  linkButton: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: spacing.sm,
  },
  linkText: {
    color: colors.accent,
    fontSize: fontSize.body,
    fontWeight: '600',
  },
  footBar: {
    backgroundColor: colors.background,
    padding: spacing.md,
  },
  grow: {
    flex: 1,
    minWidth: 0,
  },
  drawerRoot: {
    bottom: 0,
    elevation: 10,
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
    zIndex: 10,
  },
  backdrop: {
    backgroundColor: 'rgba(33, 48, 28, 0.35)',
    bottom: 0,
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  drawerPanel: {
    backgroundColor: colors.card,
    bottom: 0,
    flexDirection: 'column',
    left: 0,
    padding: spacing.md,
    // The tab bar container swallows touches in an invisible strip at the
    // panel bottom (verified on device), so the footer sits above it.
    paddingBottom: spacing.xl * 5,
    paddingTop: spacing.lg,
    position: 'absolute',
    top: 0,
    width: '84%',
  },
  drawerUser: {
    alignItems: 'center',
    borderBottomColor: colors.border,
    borderBottomWidth: 1,
    flexDirection: 'row',
    gap: spacing.sm,
    paddingBottom: spacing.md,
  },
  drawerUserName: {
    color: colors.ink,
    fontSize: fontSize.body,
    fontWeight: '700',
  },
  drawerCaption: {
    marginTop: spacing.md,
  },
  drawerList: {
    gap: spacing.sm,
    marginVertical: spacing.sm,
  },
  drawerLedgerRow: {
    alignItems: 'center',
    borderRadius: 14,
    flexDirection: 'row',
    gap: spacing.sm,
    justifyContent: 'space-between',
    minHeight: 48,
    paddingHorizontal: spacing.md,
    paddingVertical: 13,
  },
  drawerLedgerCurrent: {
    backgroundColor: colors.surface,
  },
  drawerLedgerIdle: {
    borderColor: colors.border,
    borderWidth: 1,
  },
  drawerLedgerName: {
    color: colors.ink,
    fontSize: fontSize.body,
    fontWeight: '700',
  },
  checkCircle: {
    alignItems: 'center',
    backgroundColor: colors.accent,
    borderRadius: 12,
    height: 24,
    justifyContent: 'center',
    width: 24,
  },
  checkMark: {
    color: colors.card,
    fontSize: 13,
    fontWeight: '700',
  },
  chevron: {
    color: colors.inkMuted,
    fontSize: 18,
  },
  drawerSpacer: {
    flex: 1,
  },
  drawerFooter: {
    gap: spacing.sm,
    paddingTop: spacing.md,
  },
  drawerInviteRow: {
    alignItems: 'center',
    borderColor: colors.border,
    borderRadius: radius.card,
    borderWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    minHeight: 48,
    paddingHorizontal: spacing.md,
  },
  drawerInviteText: {
    color: colors.accent,
    fontSize: fontSize.body,
    fontWeight: '700',
  },
  drawerInviteRowTop: {
    marginTop: spacing.md,
  },
  drawerInviteError: {
    marginTop: spacing.sm,
  },
  pressed: {
    opacity: 0.85,
  },
  busyButton: {
    opacity: 0.6,
  },
});
