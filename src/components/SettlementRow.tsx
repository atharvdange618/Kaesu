import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, fontSize, radius, spacing } from '@/constants/theme';
import type { Settlement } from '@/lib/api';
import { formatPaise } from '@/lib/format';
import type { LedgerTag } from '@/components/ExpenseRow';

export function SettlementRow({
  settlement,
  fromLabel,
  toLabel,
  ledgerTag,
  onPress,
}: {
  settlement: Settlement;
  fromLabel: string;
  toLabel: string;
  ledgerTag?: LedgerTag;
  onPress?: () => void;
}) {
  const note = settlement.note.trim() ? settlement.note : 'Settlement';
  const content = (
    <View style={styles.row}>
      <View style={styles.iconBox}>
        <SymbolView
          name={{ ios: 'checkmark.circle', android: 'check_circle' }}
          size={19}
          tintColor={colors.tagInkOnButter}
        />
      </View>
      <View style={styles.grow}>
        <View style={styles.noteLine}>
          <Text numberOfLines={1} style={styles.note}>
            {`${fromLabel} paid ${toLabel}`}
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
        <Text style={styles.meta}>{note}</Text>
      </View>
      <Text style={styles.amount}>{formatPaise(settlement.amountPaise)}</Text>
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
