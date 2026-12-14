import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { colors, fontSize, radius, spacing } from '@/constants/theme';
import { formatPaise } from '@/lib/format';
import {
  computeLedgerTransfers,
  computeNetPositions,
  type LedgerExpense,
  type LedgerSettlement,
} from '@/lib/ledger';

const CURRENT_USER_ID = 'atharv';

const memberNames: Readonly<Record<string, string>> = {
  atharv: 'Atharv',
  meera: 'Meera',
  rohan: 'Rohan',
  sana: 'Sana',
};

interface FixtureExpense extends LedgerExpense {
  category: string;
  note: string;
}

// Fixture ledger until the backend slice lands. Amounts are integer paise (D-019).
const expenses: readonly FixtureExpense[] = [
  {
    category: 'Rent',
    note: 'Flat 402 rent',
    paidById: 'atharv',
    participantIds: ['atharv', 'meera', 'rohan', 'sana'],
    amountPaise: 2400000,
  },
  {
    category: 'Electricity',
    note: 'November bill',
    paidById: 'meera',
    participantIds: ['atharv', 'meera', 'rohan', 'sana'],
    amountPaise: 234000,
  },
  {
    category: 'Groceries',
    note: 'Rice, oil, vegetables',
    paidById: 'rohan',
    participantIds: ['atharv', 'rohan', 'sana'],
    amountPaise: 186000,
  },
  {
    category: 'Internet',
    note: 'Monthly plan',
    paidById: 'sana',
    participantIds: ['atharv', 'meera', 'rohan', 'sana'],
    amountPaise: 99900,
  },
  {
    category: 'Other',
    note: 'Meera phone recharge',
    paidById: 'atharv',
    participantIds: ['meera'],
    amountPaise: 49900,
  },
];

const settlements: readonly LedgerSettlement[] = [
  { fromUserId: 'sana', toUserId: 'atharv', amountPaise: 200000 },
];

function nameOf(userId: string): string {
  return memberNames[userId] ?? userId;
}

function labelOf(userId: string): string {
  return userId === CURRENT_USER_ID ? 'You' : nameOf(userId);
}

export default function Index() {
  const netPositions = computeNetPositions(expenses, settlements);
  const transfers = computeLedgerTransfers(expenses, settlements);
  const myNet = netPositions.get(CURRENT_USER_ID) ?? 0;

  const summaryLabel = myNet > 0 ? "You're owed" : myNet < 0 ? 'You owe' : 'All settled up';
  const summaryColor = myNet > 0 ? colors.owedToYou : myNet < 0 ? colors.youOwe : colors.ink;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <Text style={styles.title}>Kaesu</Text>
        <Text style={styles.subtitle}>Flat 402 · 4 members · INR</Text>
      </View>

      <View style={styles.summaryCard}>
        <Text style={styles.summaryLabel}>{summaryLabel}</Text>
        {myNet !== 0 ? (
          <Text style={[styles.summaryAmount, { color: summaryColor }]}>{formatPaise(myNet)}</Text>
        ) : null}
        <Text style={styles.summaryCaption}>
          Simplified from {expenses.length} expenses and {settlements.length} settlement
        </Text>
      </View>

      <View style={styles.section}>
        <Text style={styles.heading}>Who pays whom</Text>
        {transfers.length === 0 ? (
          <View style={styles.card}>
            <Text style={styles.cardText}>Nobody owes anybody. All settled up.</Text>
          </View>
        ) : (
          transfers.map((transfer) => {
            const isToMe = transfer.toUserId === CURRENT_USER_ID;
            const isFromMe = transfer.fromUserId === CURRENT_USER_ID;
            const amountColor = isToMe ? colors.owedToYou : isFromMe ? colors.youOwe : colors.ink;
            return (
              <View key={`${transfer.fromUserId}-${transfer.toUserId}`} style={styles.card}>
                <Text style={styles.cardText}>
                  {labelOf(transfer.fromUserId)} pays {labelOf(transfer.toUserId).toLowerCase()}
                </Text>
                <Text style={[styles.cardAmount, { color: amountColor }]}>
                  {formatPaise(transfer.amountPaise)}
                </Text>
              </View>
            );
          })
        )}
      </View>

      <View style={styles.section}>
        <Text style={styles.heading}>Recent activity</Text>
        {expenses.map((expense) => (
          <View key={expense.note} style={styles.expenseCard}>
            <View style={styles.chip}>
              <Text style={styles.chipText}>{expense.category}</Text>
            </View>
            <View style={styles.expenseRow}>
              <View style={styles.expenseMain}>
                <Text style={styles.expenseNote}>{expense.note}</Text>
                <Text style={styles.expenseMeta}>
                  Paid by {labelOf(expense.paidById)} · shared by{' '}
                  {expense.participantIds.map(labelOf).join(', ')}
                </Text>
              </View>
              <Text style={styles.expenseAmount}>{formatPaise(expense.amountPaise)}</Text>
            </View>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: spacing.md,
    gap: spacing.lg,
  },
  header: {
    gap: spacing.xs,
  },
  title: {
    fontSize: fontSize.title,
    fontWeight: '700',
    color: colors.ink,
  },
  subtitle: {
    fontSize: fontSize.body,
    color: colors.inkMuted,
  },
  summaryCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  summaryLabel: {
    fontSize: fontSize.caption,
    fontWeight: '600',
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: colors.accent,
  },
  summaryAmount: {
    fontSize: fontSize.amount,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  summaryCaption: {
    fontSize: fontSize.caption,
    color: colors.inkMuted,
  },
  section: {
    gap: spacing.sm,
  },
  heading: {
    fontSize: fontSize.heading,
    fontWeight: '600',
    color: colors.ink,
  },
  card: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.card,
    padding: spacing.md,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.md,
  },
  cardText: {
    flexShrink: 1,
    fontSize: fontSize.body,
    color: colors.ink,
  },
  cardAmount: {
    fontSize: fontSize.body,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  expenseCard: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.card,
    padding: spacing.md,
    gap: spacing.sm,
  },
  chip: {
    alignSelf: 'flex-start',
    backgroundColor: colors.butter,
    borderRadius: radius.chip,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  chipText: {
    fontSize: fontSize.caption,
    fontWeight: '600',
    color: colors.ink,
  },
  expenseRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  expenseMain: {
    flexShrink: 1,
    gap: spacing.xs,
  },
  expenseNote: {
    fontSize: fontSize.body,
    fontWeight: '600',
    color: colors.ink,
  },
  expenseMeta: {
    fontSize: fontSize.caption,
    color: colors.inkMuted,
  },
  expenseAmount: {
    fontSize: fontSize.body,
    fontWeight: '700',
    color: colors.ink,
    fontVariant: ['tabular-nums'],
  },
});
