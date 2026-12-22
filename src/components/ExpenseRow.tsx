import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, fontSize, radius, spacing } from '@/constants/theme';
import type { Expense } from '@/lib/api';
import { labelOfCategory } from '@/lib/categories';
import { formatDayMonth, formatPaise } from '@/lib/format';

const categoryIcons: Readonly<Record<string, SymbolViewProps['name']>> = {
  rent: { ios: 'house', android: 'home' },
  electricity: { ios: 'bolt', android: 'bolt' },
  water: { ios: 'drop', android: 'water_drop' },
  internet: { ios: 'wifi', android: 'wifi' },
  groceries: { ios: 'cart', android: 'shopping_cart' },
  eating_out: { ios: 'fork.knife', android: 'restaurant' },
  household: { ios: 'basket', android: 'shopping_basket' },
  maid: { ios: 'sparkles', android: 'auto_awesome' },
  transport: { ios: 'car', android: 'directions_car' },
  other: { ios: 'tag', android: 'local_offer' },
};

export interface LedgerTag {
  name: string;
  accent: boolean;
}

export function ExpenseRow({
  expense,
  payerLabel,
  sharingLabel,
  progressLabel,
  variant,
  ledgerTag,
  onPress,
}: {
  expense: Expense;
  payerLabel: string;
  sharingLabel: string;
  /** Example: "1 of 2 paid". Omitted when no other participant owes a share. */
  progressLabel?: string | null;
  variant: 'dated' | 'activity';
  ledgerTag?: LedgerTag;
  onPress?: () => void;
}) {
  const note = expense.note.trim() ? expense.note : labelOfCategory(expense.category);
  const dayMonth = formatDayMonth(expense.happenedOn);
  const [day, month] = splitDayMonth(dayMonth);
  const iconName = categoryIcons[expense.category] ?? categoryIcons.other ?? 'tag';

  const content =
    variant === 'activity' ? (
      <View style={styles.row}>
        <View style={styles.iconBox}>
          <SymbolView name={iconName} size={19} tintColor={colors.tagInkOnButter} />
        </View>
        <View style={styles.grow}>
          <View style={styles.noteLine}>
            <Text numberOfLines={1} style={styles.note}>
              {note}
            </Text>
            {ledgerTag ? (
              <View
                style={[
                  styles.tag,
                  ledgerTag.accent ? styles.tagAccent : { backgroundColor: colors.surface },
                ]}
              >
                <Text
                  style={[
                    styles.tagText,
                    ledgerTag.accent ? styles.tagTextAccent : { color: colors.owedToYou },
                  ]}
                >
                  {ledgerTag.name}
                </Text>
              </View>
            ) : null}
          </View>
          <Text style={styles.meta}>
            {labelOfCategory(expense.category)} · {payerLabel} paid · {sharingLabel}
            {progressLabel ? ` · ${progressLabel}` : ''}
          </Text>
        </View>
        <Text style={styles.amount}>{formatPaise(expense.amountPaise)}</Text>
      </View>
    ) : (
      <View style={styles.row}>
        <View style={styles.dateBox}>
          <Text style={styles.dateDay}>{day}</Text>
          <Text style={styles.dateMonth}>{month}</Text>
        </View>
        <View style={styles.grow}>
          <Text numberOfLines={1} style={styles.note}>
            {note}
          </Text>
          <Text style={styles.meta}>
            Paid by {payerLabel} · {sharingLabel}
            {progressLabel ? ` · ${progressLabel}` : ''}
          </Text>
        </View>
        <Text style={styles.amount}>{formatPaise(expense.amountPaise)}</Text>
      </View>
    );

  if (!onPress) {
    return content;
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open details for ${note}`}
      onPress={onPress}
      style={({ pressed }) => [pressed && styles.pressedRow]}
    >
      {content}
    </Pressable>
  );
}

function splitDayMonth(dayMonth: string): [string, string] {
  const parts = dayMonth.split(' ');
  return [parts[0] ?? dayMonth, parts[1] ?? ''];
}

const styles = StyleSheet.create({
  row: {
    alignItems: 'flex-start',
    borderTopColor: colors.border,
    borderTopWidth: 1,
    flexDirection: 'row',
    gap: spacing.md,
    paddingVertical: spacing.sm + 2,
  },
  pressedRow: {
    opacity: 0.85,
  },
  grow: {
    flex: 1,
    minWidth: 0,
  },
  noteLine: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  note: {
    color: colors.ink,
    fontSize: fontSize.body,
    fontWeight: '600',
  },
  meta: {
    color: colors.inkMuted,
    fontSize: fontSize.caption,
    lineHeight: 17,
    marginTop: 2,
  },
  amount: {
    color: colors.ink,
    fontSize: fontSize.body,
    fontVariant: ['tabular-nums'],
    fontWeight: '700',
  },
  dateBox: {
    alignItems: 'center',
    flexShrink: 0,
    width: 36,
  },
  dateDay: {
    color: colors.ink,
    fontSize: 17,
    fontWeight: '700',
    lineHeight: 19,
  },
  dateMonth: {
    color: colors.inkMuted,
    fontSize: 11,
    fontWeight: '600',
  },
  iconBox: {
    alignItems: 'center',
    backgroundColor: colors.butter,
    borderRadius: 12,
    flexShrink: 0,
    height: 38,
    justifyContent: 'center',
    width: 38,
  },
  tag: {
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  tagAccent: {
    backgroundColor: colors.butter,
  },
  tagText: {
    fontSize: 10,
    fontWeight: '700',
  },
  tagTextAccent: {
    color: colors.tagInkOnButter,
  },
});
