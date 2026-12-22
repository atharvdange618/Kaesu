import { useAuth, useUser } from '@clerk/expo';
import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { KaesuBrand } from '@/components/KaesuBrand';
import { LoadingScreen } from '@/components/LoadingScreen';
import { colors, fontSize, radius, spacing } from '@/constants/theme';
import { monthKeyFromDate, sharePercent, shiftMonthKey, sixMonthTrend } from '@/lib/charts';
import { formatMonthName, formatPaise } from '@/lib/format';
import { useLedgerData } from '@/lib/ledger-data';
import { goHome } from '@/lib/navigation';

export default function InsightsScreen() {
  const { isLoaded, isSignedIn } = useAuth();
  const { user } = useUser();

  if (!isLoaded) {
    return (
      <LoadingScreen
        title="Getting your account ready"
        description="Checking your sign-in before opening insights."
        tip="Insights compare your share with what the whole group spent."
      />
    );
  }

  if (!isSignedIn) {
    return <Redirect href="/sign-in" />;
  }

  return <InsightsContent currentUserId={user?.id ?? ''} />;
}

function InsightsContent({ currentUserId }: { currentUserId: string }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const ledgerData = useLedgerData();
  const [currentMonth] = useState(() => monthKeyFromDate(new Date()));
  const [endMonth, setEndMonth] = useState(currentMonth);

  const goBack = (): void => {
    if (router.canGoBack()) {
      router.back();
    } else {
      goHome(router);
    }
  };

  if (ledgerData.state.kind === 'loading') {
    return (
      <LoadingScreen
        title="Adding up your months"
        variant="skeleton"
        description="Bringing in expenses across all your ledgers."
        tip="Each month shows what the group spent and what your share was."
      />
    );
  }

  if (ledgerData.state.kind === 'error') {
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <KaesuBrand textStyle={styles.brand} />
        <View style={styles.card}>
          <Text style={styles.bodyText}>{ledgerData.state.message}</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Retry loading insights"
          onPress={ledgerData.retry}
          style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
        >
          <Text style={styles.primaryButtonText}>Try again</Text>
        </Pressable>
      </ScrollView>
    );
  }

  if (ledgerData.state.kind === 'no-ledger') {
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <KaesuBrand textStyle={styles.brand} />
        <View style={styles.card}>
          <Text style={styles.bodyText}>
            No ledgers yet. Create one from Home to see spending insights here.
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back to your ledger"
          onPress={() => goHome(router)}
          style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
        >
          <Text style={styles.primaryButtonText}>Back to your ledger</Text>
        </Pressable>
      </ScrollView>
    );
  }

  const { allExpenses } = ledgerData.state.data;
  const trend = sixMonthTrend(allExpenses, currentUserId, endMonth);
  const groupTotal = trend.reduce((sum, point) => sum + point.groupPaise, 0);
  const userTotal = trend.reduce((sum, point) => sum + point.userPaise, 0);
  const maxPaise = Math.max(1, ...trend.map((point) => point.groupPaise));
  const rangeLabel = `${trend[0]?.label ?? ''} to ${trend[trend.length - 1]?.label ?? ''}`;
  const endMonthLabel = formatMonthName(`${endMonth}-01`);

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing.xl }]}
    >
      <View style={styles.headerRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Go back"
          hitSlop={8}
          onPress={goBack}
          style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
        >
          <Text style={styles.backText}>Back</Text>
        </Pressable>
        <KaesuBrand textStyle={styles.brand} />
      </View>

      <View>
        <Text accessibilityRole="header" style={styles.title}>
          Spending insights
        </Text>
        <Text style={styles.subtitle}>Across all your ledgers</Text>
      </View>

      <View style={styles.monthPickerRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Previous six months"
          hitSlop={8}
          onPress={() => setEndMonth((month) => shiftMonthKey(month, -6))}
          style={({ pressed }) => [styles.monthArrow, pressed && styles.pressed]}
        >
          <Text style={styles.monthArrowText}>‹</Text>
        </Pressable>
        <View style={styles.rangeBox}>
          <Text style={styles.rangeLabel}>{rangeLabel}</Text>
          <Text style={styles.rangeEnd}>ending {endMonthLabel}</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Next six months"
          accessibilityState={{ disabled: endMonth >= currentMonth }}
          disabled={endMonth >= currentMonth}
          hitSlop={8}
          onPress={() => setEndMonth((month) => shiftMonthKey(month, 6))}
          style={({ pressed }) => [
            styles.monthArrow,
            pressed && styles.pressed,
            endMonth >= currentMonth && styles.busyButton,
          ]}
        >
          <Text style={styles.monthArrowText}>›</Text>
        </Pressable>
      </View>

      <View style={styles.card}>
        <Text style={styles.caption}>Last six months</Text>
        {groupTotal === 0 ? (
          <Text style={styles.mutedText}>
            No expenses between {rangeLabel}. Add an expense to start the trend.
          </Text>
        ) : (
          <>
            <View style={styles.legendRow}>
              <View style={styles.legendItem}>
                <View style={[styles.swatch, styles.groupSwatch]} />
                <Text style={styles.legendText}>Group total</Text>
              </View>
              <View style={styles.legendItem}>
                <View style={[styles.swatch, styles.userSwatch]} />
                <Text style={styles.legendText}>Your share</Text>
              </View>
            </View>
            <View style={styles.chart}>
              {trend.map((point) => (
                <View
                  key={point.monthKey}
                  accessibilityLabel={`${point.label}: group ${formatPaise(point.groupPaise)}, your share ${formatPaise(point.userPaise)}`}
                  style={styles.column}
                >
                  <View style={styles.bars}>
                    <View
                      style={[
                        styles.bar,
                        styles.groupBar,
                        {
                          height: `${(point.groupPaise / maxPaise) * 100}%`,
                        },
                      ]}
                    />
                    <View
                      style={[
                        styles.bar,
                        styles.userBar,
                        {
                          height: `${(point.userPaise / maxPaise) * 100}%`,
                        },
                      ]}
                    />
                  </View>
                  <Text style={styles.columnLabel}>{point.label}</Text>
                  <Text style={styles.columnAmount}>{formatPaise(point.groupPaise)}</Text>
                </View>
              ))}
            </View>
          </>
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.caption}>Six-month totals</Text>
        <View style={styles.totalRow}>
          <Text style={styles.totalLabel}>Group spent</Text>
          <Text style={styles.totalValue}>{formatPaise(groupTotal)}</Text>
        </View>
        <View style={styles.totalRow}>
          <Text style={styles.totalLabel}>Your share</Text>
          <Text style={styles.totalValue}>{formatPaise(userTotal)}</Text>
        </View>
        <View style={styles.totalRow}>
          <Text style={styles.totalLabel}>Your part of group spend</Text>
          <Text style={styles.totalValue}>{sharePercent(userTotal, groupTotal)}%</Text>
        </View>
        <Text style={styles.mutedText}>
          Group total counts every expense in your ledgers. Your share only counts expenses you took
          part in.
        </Text>
      </View>
    </ScrollView>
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
  },
  headerRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  backButton: {
    justifyContent: 'center',
    minHeight: 44,
    paddingRight: spacing.md,
  },
  backText: {
    color: colors.accent,
    fontSize: fontSize.body,
    fontWeight: '700',
  },
  brand: {
    color: colors.ink,
    fontSize: fontSize.title,
    fontWeight: '700',
  },
  title: {
    color: colors.ink,
    fontSize: fontSize.heading,
    fontWeight: '700',
  },
  subtitle: {
    color: colors.inkMuted,
    fontSize: fontSize.body,
    marginTop: 2,
  },
  monthPickerRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.xs,
  },
  monthArrow: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    minWidth: 36,
  },
  monthArrowText: {
    color: colors.accent,
    fontSize: 24,
    fontWeight: '700',
    lineHeight: 28,
  },
  rangeBox: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: 14,
    flex: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
  },
  rangeLabel: {
    color: colors.ink,
    fontSize: 13,
    fontWeight: '700',
  },
  rangeEnd: {
    color: colors.inkMuted,
    fontSize: fontSize.caption,
    marginTop: 2,
  },
  card: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderRadius: radius.card,
    borderWidth: 1,
    gap: spacing.sm,
    padding: spacing.md,
  },
  caption: {
    color: colors.inkMuted,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  bodyText: {
    color: colors.ink,
    fontSize: fontSize.body,
  },
  mutedText: {
    color: colors.inkMuted,
    fontSize: fontSize.caption,
    lineHeight: 17,
  },
  legendRow: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  legendItem: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.xs,
  },
  swatch: {
    borderRadius: 4,
    height: 10,
    width: 10,
  },
  groupSwatch: {
    backgroundColor: colors.surface,
    borderColor: colors.accent,
    borderWidth: 1,
  },
  userSwatch: {
    backgroundColor: colors.accent,
  },
  legendText: {
    color: colors.ink,
    fontSize: fontSize.caption,
  },
  chart: {
    alignItems: 'flex-end',
    flexDirection: 'row',
    gap: spacing.xs,
    marginTop: spacing.sm,
  },
  column: {
    alignItems: 'center',
    flex: 1,
    gap: spacing.xs,
  },
  bars: {
    alignItems: 'flex-end',
    flexDirection: 'row',
    gap: 3,
    height: 140,
    width: '100%',
  },
  bar: {
    borderRadius: 4,
    flex: 1,
  },
  groupBar: {
    backgroundColor: colors.surface,
    borderColor: colors.accent,
    borderWidth: 1,
  },
  userBar: {
    backgroundColor: colors.accent,
  },
  columnLabel: {
    color: colors.ink,
    fontSize: fontSize.caption,
    fontWeight: '700',
  },
  columnAmount: {
    color: colors.inkMuted,
    fontSize: 10,
    fontVariant: ['tabular-nums'],
  },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  totalLabel: {
    color: colors.inkMuted,
    fontSize: fontSize.body,
  },
  totalValue: {
    color: colors.ink,
    fontSize: fontSize.body,
    fontVariant: ['tabular-nums'],
    fontWeight: '700',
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
    opacity: 0.5,
  },
});
