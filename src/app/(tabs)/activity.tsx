import { useAuth, useUser } from '@clerk/expo';
import { Redirect, useFocusEffect, useRouter, type Href } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ActivityRow } from '@/components/ActivityRow';
import { Avatar } from '@/components/Avatar';
import { ExpenseRow } from '@/components/ExpenseRow';
import { KaesuBrand } from '@/components/KaesuBrand';
import { LoadingScreen } from '@/components/LoadingScreen';
import { SettlementRow } from '@/components/SettlementRow';
import { colors, fontSize, radius, spacing } from '@/constants/theme';
import type { Expense, Settlement } from '@/lib/api';
import { formatDayMonth, formatMonthName, formatPaise, toDateString } from '@/lib/format';
import {
  useLedgerData,
  type TaggedActivity,
  type TaggedExpense,
  type TaggedSettlement,
} from '@/lib/ledger-data';

type TimelineItem =
  | { kind: 'expense'; date: string; expense: TaggedExpense }
  | { kind: 'settlement'; date: string; settlement: TaggedSettlement }
  | { kind: 'activity'; date: string; entry: TaggedActivity };

interface DayGroup {
  key: string;
  label: string;
  items: TimelineItem[];
}

function joinNames(names: string[]): string {
  if (names.length <= 1) {
    return names[0] ?? '';
  }
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

export default function ActivityScreen() {
  const { isLoaded, isSignedIn } = useAuth();
  const { user } = useUser();
  const router = useRouter();
  const data = useLedgerData();

  const refreshData = data.refresh;
  useFocusEffect(
    useCallback(() => {
      refreshData();
    }, [refreshData]),
  );

  const [today] = useState(() => toDateString(new Date()));
  const [yesterday] = useState(() => {
    const date = new Date();
    date.setDate(date.getDate() - 1);
    return toDateString(date);
  });

  if (!isLoaded) {
    return (
      <LoadingScreen
        title="Getting your account ready"
        description="Checking your sign-in before loading your activity."
        tip="Kaesu keeps household costs and repayments together."
      />
    );
  }

  if (!isSignedIn) {
    return <Redirect href="/sign-in" />;
  }

  const clerkName =
    user?.fullName ??
    [user?.firstName, user?.lastName].filter(Boolean).join(' ') ??
    user?.primaryEmailAddress?.emailAddress ??
    'You';

  if (data.state.kind === 'loading') {
    return (
      <LoadingScreen
        title="Gathering your activity"
        variant="skeleton"
        description="Bringing expenses and repayments from your ledgers into one timeline."
        tip="Open an expense from the timeline to review or correct it."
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
          accessibilityLabel="Retry loading activity"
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
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <View style={styles.headerRow}>
          <KaesuBrand textStyle={styles.brand} />
          <Avatar name={clerkName} tint="me" />
        </View>
        <Text style={styles.title}>Activity</Text>
        <View style={styles.card}>
          <Text style={styles.cardText}>
            No ledgers yet. Create one from Home to see activity here.
          </Text>
        </View>
      </ScrollView>
    );
  }

  const { ledgers, allExpenses, allSettlements, allActivity } = data.state.data;
  const currentUserId = user?.id ?? '';
  const ledgerIndexById = new Map(ledgers.map((ledger, index) => [ledger.id, index]));
  const memberCountById = new Map(ledgers.map((ledger) => [ledger.id, ledger.memberCount]));
  const statusByLedgerId = new Map(ledgers.map((ledger) => [ledger.id, ledger.status]));

  const monthPrefix = today.slice(0, 7);
  const monthTotalPaise = allExpenses
    .filter((expense) => expense.happenedOn.startsWith(monthPrefix))
    .reduce((sum, expense) => sum + expense.amountPaise, 0);

  const timeline: TimelineItem[] = [
    ...allExpenses.map((expense): TimelineItem => ({
      kind: 'expense',
      date: expense.happenedOn,
      expense,
    })),
    ...allSettlements.map((settlement): TimelineItem => ({
      kind: 'settlement',
      date: settlement.paidOn,
      settlement,
    })),
    ...allActivity
      .filter(
        (entry) =>
          (entry.entityType === 'expense' || entry.entityType === 'settlement') &&
          entry.action !== 'created',
      )
      .map((entry): TimelineItem => ({
        kind: 'activity',
        date: toDateString(new Date(entry.createdAt)),
        entry,
      })),
  ].sort((a, b) => {
    if (a.date !== b.date) {
      return a.date < b.date ? 1 : -1;
    }
    const order = (kind: TimelineItem['kind']): number =>
      kind === 'expense' ? 0 : kind === 'settlement' ? 1 : 2;
    return order(a.kind) - order(b.kind);
  });

  const groups: DayGroup[] = [];
  for (const item of timeline) {
    const label =
      item.date === today
        ? 'Today'
        : item.date === yesterday
          ? 'Yesterday'
          : formatDayMonth(item.date);
    const lastGroup = groups[groups.length - 1];
    if (lastGroup && lastGroup.key === item.date) {
      lastGroup.items.push(item);
    } else {
      groups.push({ key: item.date, label, items: [item] });
    }
  }

  const payerLabelOf = (expense: Expense): string =>
    expense.paidById === currentUserId
      ? 'You'
      : expense.paidByName.trim()
        ? expense.paidByName
        : expense.paidById;

  const settlementFromLabelOf = (settlement: Settlement): string =>
    settlement.fromUserId === currentUserId
      ? 'You'
      : settlement.fromUserName.trim()
        ? settlement.fromUserName
        : settlement.fromUserId;
  const settlementToLabelOf = (settlement: Settlement): string =>
    settlement.toUserId === currentUserId
      ? 'you'
      : settlement.toUserName.trim()
        ? settlement.toUserName
        : settlement.toUserId;

  const sharingLabelOf = (expense: Expense): string => {
    const memberCount = memberCountById.get(expense.ledgerId);
    if (memberCount !== undefined && expense.participantIds.length === memberCount) {
      return 'split all';
    }
    return memberCount !== undefined
      ? `split ${expense.participantIds.length} of ${memberCount}`
      : `split ${expense.participantIds.length}`;
  };

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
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
        <KaesuBrand textStyle={styles.brand} />
        <Avatar name={clerkName} tint="me" />
      </View>
      <Text style={styles.title}>Activity</Text>
      <Text style={styles.meta}>All your ledgers · {joinNames(ledgers.map((l) => l.name))}</Text>

      <View style={styles.monthStrip}>
        <Text style={styles.monthLabel}>{formatMonthName(today)} across ledgers</Text>
        <Text style={styles.monthTotal}>{formatPaise(monthTotalPaise)}</Text>
      </View>

      {data.refreshError ? (
        <View style={[styles.card, styles.bannerRow]}>
          <Text accessibilityRole="alert" style={[styles.cardText, styles.errorText]}>
            {data.refreshError}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Retry loading activity"
            hitSlop={8}
            onPress={data.forceRefresh}
            style={styles.linkButton}
          >
            <Text style={styles.linkText}>Try again</Text>
          </Pressable>
        </View>
      ) : null}

      {timeline.length === 0 ? (
        <View style={styles.card}>
          <Text style={styles.cardText}>
            No expenses yet across your ledgers. Log one from Home.
          </Text>
        </View>
      ) : (
        groups.map((group) => (
          <View key={group.key} style={styles.group}>
            <Text style={styles.caption}>{group.label}</Text>
            {group.items.map((item) =>
              item.kind === 'expense' ? (
                <ExpenseRow
                  key={item.expense.id}
                  expense={item.expense}
                  payerLabel={payerLabelOf(item.expense)}
                  sharingLabel={sharingLabelOf(item.expense)}
                  variant="activity"
                  ledgerTag={{
                    name: item.expense.ledgerName,
                    accent: (ledgerIndexById.get(item.expense.ledgerId) ?? 0) % 2 === 0,
                  }}
                  onPress={
                    statusByLedgerId.get(item.expense.ledgerId) === 'active'
                      ? () =>
                          router.push(
                            `/expenses/new?ledgerId=${encodeURIComponent(item.expense.ledgerId)}&expenseId=${encodeURIComponent(item.expense.id)}` as Href,
                          )
                      : undefined
                  }
                />
              ) : item.kind === 'settlement' ? (
                <SettlementRow
                  key={item.settlement.id}
                  settlement={item.settlement}
                  fromLabel={settlementFromLabelOf(item.settlement)}
                  toLabel={settlementToLabelOf(item.settlement)}
                  ledgerTag={{
                    name: item.settlement.ledgerName,
                    accent: (ledgerIndexById.get(item.settlement.ledgerId) ?? 0) % 2 === 0,
                  }}
                  onPress={
                    statusByLedgerId.get(item.settlement.ledgerId) === 'active' ||
                    item.settlement.fromUserId === currentUserId ||
                    item.settlement.toUserId === currentUserId
                      ? () =>
                          router.push(
                            `/settlements/edit?ledgerId=${encodeURIComponent(item.settlement.ledgerId)}&settlementId=${encodeURIComponent(item.settlement.id)}` as Href,
                          )
                      : undefined
                  }
                />
              ) : (
                <ActivityRow
                  key={item.entry.id}
                  entry={item.entry}
                  actorLabel={item.entry.actorId === currentUserId ? 'You' : item.entry.actorName}
                  ledgerTag={{
                    name: item.entry.ledgerName,
                    accent: (ledgerIndexById.get(item.entry.ledgerId) ?? 0) % 2 === 0,
                  }}
                />
              ),
            )}
          </View>
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: {
    backgroundColor: colors.background,
    flex: 1,
  },
  content: {
    gap: spacing.sm,
    padding: spacing.md,
    paddingBottom: spacing.lg,
  },
  brand: {
    color: colors.ink,
    fontSize: fontSize.title,
    fontWeight: '700',
  },
  headerRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  title: {
    color: colors.ink,
    fontSize: 19,
    fontWeight: '700',
    marginTop: spacing.md,
  },
  meta: {
    color: colors.inkMuted,
    fontSize: 12,
    lineHeight: 17,
  },
  mutedText: {
    color: colors.inkMuted,
    fontSize: fontSize.body,
  },
  card: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderRadius: radius.card,
    borderWidth: 1,
    marginTop: spacing.md,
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
  errorText: {
    color: colors.youOwe,
    fontWeight: '600',
  },
  monthStrip: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
  },
  monthLabel: {
    color: colors.ink,
    fontSize: 13,
    fontWeight: '600',
  },
  monthTotal: {
    color: colors.ink,
    fontSize: fontSize.body,
    fontVariant: ['tabular-nums'],
    fontWeight: '700',
  },
  caption: {
    color: colors.inkMuted,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  group: {
    marginTop: spacing.md,
  },
  primaryButton: {
    alignItems: 'center',
    backgroundColor: colors.accent,
    borderRadius: radius.card,
    justifyContent: 'center',
    marginTop: spacing.md,
    minHeight: 48,
    paddingHorizontal: spacing.md,
  },
  primaryButtonText: {
    color: colors.card,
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
  pressed: {
    opacity: 0.85,
  },
});
