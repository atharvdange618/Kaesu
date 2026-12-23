import { isDeletedMember } from '../../../shared/ledger';
import { useAuth, useUser } from '@clerk/expo';
import { Redirect, useFocusEffect, useRouter, type Href } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  BackHandler,
  PanResponder,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { Avatar } from '@/components/Avatar';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { ExpenseRow } from '@/components/ExpenseRow';
import { KaesuBrand } from '@/components/KaesuBrand';
import { LoadingScreen } from '@/components/LoadingScreen';
import { colors, fontSize, radius, spacing } from '@/constants/theme';
import { labelOfCategory } from '@/lib/categories';
import { ledgerErrorMessage, useLedgerData } from '@/lib/ledger-data';
import { formatPaise, kolkataDayOfMonth } from '@/lib/format';
import {
  expenseProgressLabel,
  trackExpense,
  transferLabel,
  transfersForUser,
} from '@/lib/settlement-tracking';
import { validateLedgerName } from '@/lib/validation';

const RECENT_LIMIT = 5;

export default function Index() {
  const { isLoaded, isSignedIn } = useAuth();

  if (!isLoaded) {
    return (
      <LoadingScreen
        title="Getting your account ready"
        description="Checking your sign-in before opening your shared ledger."
        tip="Kaesu keeps household costs and repayments together."
      />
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
  const { user } = useUser();
  const data = useLedgerData();

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [newLedgerName, setNewLedgerName] = useState('');
  const [creatingFirst, setCreatingFirst] = useState(false);
  const [createFirstError, setCreateFirstError] = useState<string | null>(null);
  const [drawerName, setDrawerName] = useState('');
  const [drawerCreating, setDrawerCreating] = useState(false);
  const [drawerError, setDrawerError] = useState<string | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deletingLedger, setDeletingLedger] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const refreshData = data.refresh;
  const [drawerPan] = useState(() => new Animated.Value(0));
  const [drawerPanResponder] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_event, gesture) =>
        gesture.dx < -12 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5,
      onPanResponderGrant: () => {
        drawerPan.stopAnimation();
      },
      onPanResponderMove: (_event, gesture) => {
        drawerPan.setValue(Math.min(0, gesture.dx));
      },
      onPanResponderRelease: (_event, gesture) => {
        if (gesture.dx < -90 || gesture.vx < -0.8) {
          setDrawerOpen(false);
          drawerPan.setValue(0);
        } else {
          Animated.spring(drawerPan, { toValue: 0, useNativeDriver: true }).start();
        }
      },
      onPanResponderTerminate: () => {
        Animated.spring(drawerPan, { toValue: 0, useNativeDriver: true }).start();
      },
    }),
  );

  useEffect(() => {
    if (drawerOpen) {
      drawerPan.setValue(0);
    }
  }, [drawerOpen, drawerPan]);

  useEffect(() => {
    if (!drawerOpen) {
      return;
    }
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setDrawerOpen(false);
      return true;
    });
    return () => {
      subscription.remove();
    };
  }, [drawerOpen]);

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
    const error = validateLedgerName(newLedgerName);
    if (error) {
      setCreateFirstError(error);
      return;
    }
    setCreateFirstError(null);
    setCreatingFirst(true);
    try {
      await data.createLedger(newLedgerName.trim());
      setNewLedgerName('');
    } catch (error) {
      setCreateFirstError(ledgerErrorMessage(error));
    } finally {
      setCreatingFirst(false);
    }
  };

  const handleCreateInDrawer = async (): Promise<void> => {
    const error = validateLedgerName(drawerName);
    if (error) {
      setDrawerError(error);
      return;
    }
    setDrawerError(null);
    setDrawerCreating(true);
    try {
      setDrawerName('');
      await data.createLedger(drawerName.trim());
      setDrawerOpen(false);
    } catch (error) {
      setDrawerError(ledgerErrorMessage(error));
    } finally {
      setDrawerCreating(false);
    }
  };

  const handleDeleteLedger = async (ledgerId: string): Promise<void> => {
    setDeleteError(null);
    setDeletingLedger(true);
    try {
      await data.deleteLedger(ledgerId);
      setConfirmDeleteOpen(false);
      setDrawerOpen(false);
    } catch (error) {
      setConfirmDeleteOpen(false);
      setDeleteError(ledgerErrorMessage(error));
    } finally {
      setDeletingLedger(false);
    }
  };

  if (data.state.kind === 'loading') {
    return (
      <LoadingScreen
        title="Pulling your ledger together"
        variant="skeleton"
        description="Checking the latest balances and expenses."
        tip="Balances update when anyone logs a cost or records a repayment."
      />
    );
  }

  if (data.state.kind === 'error') {
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <KaesuBrand textStyle={styles.brand} />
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
        contentContainerStyle={[styles.content, styles.onboardingContent]}
        keyboardShouldPersistTaps="handled"
      >
        <KaesuBrand />
        <View style={styles.onboardingIntro}>
          <View style={styles.onboardingHero}>
            <View style={styles.onboardingMark}>
              <Text style={styles.onboardingMarkText}>✓</Text>
            </View>
            <Text accessibilityRole="header" style={styles.onboardingTitle}>
              Your account is ready.
            </Text>
            <Text style={styles.onboardingDescription}>
              Every home or friend group gets its own space for expenses and balances.
            </Text>
          </View>
        </View>
        <View style={styles.onboardingForm}>
          <Text accessibilityRole="header" style={styles.onboardingHeading}>
            Create your first ledger
          </Text>
          <Text style={styles.mutedText}>Give your group a name. You can invite people next.</Text>
          <Text style={styles.fieldLabel}>Ledger name</Text>
          <TextInput
            accessibilityLabel="Ledger name"
            editable={!creatingFirst}
            onChangeText={setNewLedgerName}
            placeholder="Flat 402"
            placeholderTextColor={colors.inkMuted}
            style={[styles.input, styles.onboardingControl]}
            returnKeyType="go"
            onSubmitEditing={() => {
              if (!creatingFirst) void handleCreateFirstLedger();
            }}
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
              styles.onboardingControl,
              styles.onboardingPrimary,
              pressed && styles.pressed,
              creatingFirst && styles.busyButton,
            ]}
          >
            <Text style={styles.primaryButtonText}>
              {creatingFirst ? 'Creating…' : 'Create ledger'}
            </Text>
          </Pressable>
          <View style={styles.onboardingDivider} />
          <Text style={styles.mutedText}>Already invited to a ledger?</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Join a ledger with a code"
            disabled={creatingFirst}
            onPress={() => router.push('/join')}
            style={({ pressed }) => [
              styles.outlinedButton,
              styles.onboardingControl,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.outlinedButtonText}>Join with an invite code</Text>
          </Pressable>
        </View>
      </ScrollView>
    );
  }

  const { ledger, ledgers, members, balances, expenses, settlements, templates } = data.state.data;

  const nameById = new Map(members.map((member) => [member.userId, member.name]));
  const nameOf = (userId: string): string =>
    nameById.get(userId) ??
    balances.positions.find((position) => position.userId === userId)?.name ??
    userId;
  const labelOf = (userId: string): string => (userId === currentUserId ? 'You' : nameOf(userId));

  const myPosition = balances.positions.find((position) => position.userId === currentUserId);
  const myNet = myPosition?.netPaise ?? 0;
  const myStatus = members.find((member) => member.userId === currentUserId)?.status;

  // Variable bills whose due day is today (IST, D-017) nag the payer in app;
  // push notifications land with the Expo push slice (D-020).
  const dueTodayTemplates =
    myStatus === 'active'
      ? templates.filter(
          (template) =>
            template.mode === 'variable' &&
            !template.paused &&
            template.dueDay === kolkataDayOfMonth(),
        )
      : [];

  const myTransfers = transfersForUser(balances.transfers, currentUserId);
  const largestTransfer = (direction: 'in' | 'out') =>
    myTransfers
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
            onRefresh={data.forceRefresh}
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
              <KaesuBrand textStyle={styles.brand} />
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
              onPress={data.forceRefresh}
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

        {dueTodayTemplates.length > 0 ? (
          <View style={styles.section}>
            <Text style={styles.caption}>Due today</Text>
            {dueTodayTemplates.map((template) => (
              <View key={template.id} style={styles.card}>
                <Text style={styles.cardText}>
                  {labelOfCategory(template.category)} is due today
                  {template.note ? ` · ${template.note}` : ''}.
                </Text>
                <Text style={styles.meta}>
                  {`Usually paid by ${template.paidById === currentUserId ? 'you' : template.paidByName} · ${template.participantIds.length} share it`}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Log ${labelOfCategory(template.category)}`}
                  onPress={() =>
                    router.push(
                      `/expenses/new?ledgerId=${encodeURIComponent(ledger.id)}&paidBy=${encodeURIComponent(template.paidById)}&participants=${encodeURIComponent(template.participantIds.join(','))}&category=${encodeURIComponent(template.category)}&note=${encodeURIComponent(template.note)}` as Href,
                    )
                  }
                  style={({ pressed }) => [styles.dueTodayButton, pressed && styles.pressed]}
                >
                  <Text style={styles.dueTodayButtonText}>Log it</Text>
                </Pressable>
              </View>
            ))}
          </View>
        ) : null}

        <View style={styles.section}>
          <Text style={styles.caption}>Settle up</Text>
          {myTransfers.length === 0 ? (
            <View style={styles.card}>
              <Text style={styles.cardText}>
                {expenses.length === 0
                  ? 'No balances yet. Balances appear once the first expense is logged.'
                  : 'You have no payments to settle.'}
              </Text>
            </View>
          ) : (
            myTransfers.map((transfer) => {
              const counterpartyId =
                transfer.fromUserId === currentUserId ? transfer.toUserId : transfer.fromUserId;
              const deleted = isDeletedMember(counterpartyId);
              const settleLabel = deleted
                ? transfer.fromUserId === currentUserId
                  ? 'You owe Deleted member'
                  : 'Deleted member owes you'
                : transferLabel(transfer, currentUserId, nameOf);
              return (
                <View key={`${transfer.fromUserId}-${transfer.toUserId}`} style={styles.settleRow}>
                  <Avatar name={nameOf(counterpartyId)} />
                  <Text style={styles.settleLabel}>{settleLabel}</Text>
                  <Text style={styles.settleAmount}>{formatPaise(transfer.amountPaise)}</Text>
                  {deleted ? (
                    <Text style={styles.meta}>Account deleted</Text>
                  ) : (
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
                  )}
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
                  progressLabel={expenseProgressLabel(trackExpense(expense, settlements))}
                  variant="dated"
                  onPress={() =>
                    router.push(
                      `/details?kind=expense&ledgerId=${encodeURIComponent(ledger.id)}&id=${encodeURIComponent(expense.id)}` as Href,
                    )
                  }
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
          <Animated.View
            style={[styles.drawerPanel, { transform: [{ translateX: drawerPan }] }]}
            {...drawerPanResponder.panHandlers}
          >
            <View style={styles.drawerUser}>
              <Avatar name={clerkName} size={42} tint="me" />
              <View style={styles.grow}>
                <Text style={styles.drawerUserName}>{clerkName}</Text>
                <Text style={styles.meta}>{clerkEmail}</Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close ledger drawer"
                hitSlop={8}
                onPress={() => setDrawerOpen(false)}
                style={styles.linkButton}
              >
                <Text style={styles.linkText}>Close</Text>
              </Pressable>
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

            {myStatus === 'active' ? (
              <>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Invite to ${ledger.name}`}
                  onPress={() => {
                    setDrawerOpen(false);
                    router.push(`/invites?ledgerId=${encodeURIComponent(ledger.id)}` as Href);
                  }}
                  style={({ pressed }) => [
                    styles.drawerInviteRow,
                    styles.drawerInviteRowTop,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={styles.drawerInviteText}>Invite to {ledger.name}</Text>
                  <Text style={styles.chevron}>›</Text>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Recurring bills"
                  onPress={() => {
                    setDrawerOpen(false);
                    router.push(`/recurring?ledgerId=${encodeURIComponent(ledger.id)}` as Href);
                  }}
                  style={({ pressed }) => [
                    styles.drawerInviteRow,
                    styles.drawerInviteRowTop,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={styles.drawerInviteText}>Recurring bills</Text>
                  <Text style={styles.chevron}>›</Text>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Members"
                  onPress={() => {
                    setDrawerOpen(false);
                    router.push(`/members?ledgerId=${encodeURIComponent(ledger.id)}` as Href);
                  }}
                  style={({ pressed }) => [
                    styles.drawerInviteRow,
                    styles.drawerInviteRowTop,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={styles.drawerInviteText}>Members</Text>
                  <Text style={styles.chevron}>›</Text>
                </Pressable>
              </>
            ) : null}

            {ledger.createdById === currentUserId ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Delete ${ledger.name}`}
                disabled={deletingLedger}
                onPress={() => {
                  setDeleteError(null);
                  setConfirmDeleteOpen(true);
                }}
                style={({ pressed }) => [
                  styles.drawerDeleteRow,
                  pressed && styles.pressed,
                  deletingLedger && styles.busyButton,
                ]}
              >
                <Text style={styles.drawerDeleteText}>
                  {deletingLedger ? 'Deleting…' : 'Delete ledger'}
                </Text>
              </Pressable>
            ) : null}
            {deleteError ? (
              <Text accessibilityRole="alert" style={styles.errorText}>
                {deleteError}
              </Text>
            ) : null}

            <View style={styles.drawerSpacer} />
            <View style={styles.drawerFooter}>
              <TextInput
                accessibilityLabel="New ledger name"
                editable={!drawerCreating}
                onChangeText={setDrawerName}
                placeholder="New ledger name"
                placeholderTextColor={colors.inkMuted}
                style={[styles.input, styles.drawerInput]}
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
          </Animated.View>
        </View>
      ) : null}

      <ConfirmDialog
        busyLabel="Deleting…"
        cancelLabel="Keep ledger"
        confirmBusy={deletingLedger}
        confirmLabel="Delete ledger"
        destructive
        message={`This permanently deletes "${ledger.name}" and every expense, settlement, recurring bill and activity entry for all members. This cannot be undone.`}
        onCancel={() => {
          if (!deletingLedger) {
            setConfirmDeleteOpen(false);
          }
        }}
        onConfirm={() => void handleDeleteLedger(ledger.id)}
        title={`Delete "${ledger.name}"?`}
        visible={confirmDeleteOpen}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    backgroundColor: colors.background,
    flex: 1,
  },
  content: {
    gap: spacing.lg,
    padding: spacing.md,
    paddingBottom: spacing.lg,
  },
  onboardingContent: {
    flexGrow: 1,
    alignSelf: 'center',
    width: '100%',
    maxWidth: 480,
    paddingHorizontal: spacing.lg,
  },
  onboardingIntro: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  onboardingHero: {
    backgroundColor: '#294431',
    borderRadius: 28,
    padding: spacing.lg,
    gap: spacing.md,
  },
  onboardingMark: {
    backgroundColor: colors.butter,
    borderRadius: radius.card,
    height: 48,
    width: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  onboardingMarkText: {
    color: colors.tagInkOnButter,
    fontSize: fontSize.title,
    fontWeight: '700',
  },
  onboardingTitle: {
    color: colors.background,
    fontSize: 34,
    lineHeight: 40,
    letterSpacing: -1.4,
    fontWeight: '700',
  },
  onboardingDescription: {
    color: colors.surface,
    fontSize: fontSize.body,
    lineHeight: 22,
  },
  onboardingForm: {
    gap: spacing.md,
  },
  onboardingHeading: {
    color: colors.ink,
    fontSize: fontSize.title,
    fontWeight: '700',
    letterSpacing: -0.7,
  },
  onboardingControl: {
    minHeight: 54,
  },
  onboardingPrimary: {
    backgroundColor: '#294431',
  },
  onboardingDivider: {
    height: 1,
    backgroundColor: colors.border,
    marginVertical: spacing.xs,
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
  dueTodayButton: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: colors.accent,
    borderRadius: radius.pill,
    justifyContent: 'center',
    marginTop: spacing.sm,
    minHeight: 44,
    paddingHorizontal: spacing.md,
  },
  dueTodayButtonText: {
    color: colors.card,
    fontSize: 13,
    fontWeight: '700',
  },
  settleButtonText: {
    color: colors.accent,
    fontSize: 13,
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
    paddingBottom: spacing.md,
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
    borderTopColor: colors.border,
    borderTopWidth: 1,
    gap: spacing.sm,
    paddingTop: spacing.md,
  },
  drawerInput: {
    backgroundColor: colors.background,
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
  drawerDeleteRow: {
    alignItems: 'center',
    borderColor: colors.danger,
    borderRadius: radius.card,
    borderWidth: 1,
    justifyContent: 'center',
    marginTop: spacing.md,
    minHeight: 48,
    paddingHorizontal: spacing.md,
  },
  drawerDeleteText: {
    color: colors.danger,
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
