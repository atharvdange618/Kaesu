import { SymbolView } from 'expo-symbols';
import { StyleSheet, Text, View } from 'react-native';

import { colors, fontSize, radius, spacing } from '@/constants/theme';
import type { ActivityEntry, ExpenseSnapshot, SettlementSnapshot } from '@/lib/api';
import { labelOfCategory } from '@/lib/categories';
import { formatDateLabel, formatPaise } from '@/lib/format';
import type { LedgerTag } from '@/components/ExpenseRow';

function isExpenseSnapshot(
  entry: ActivityEntry,
): entry is ActivityEntry & { snapshot: ExpenseSnapshot } {
  return entry.snapshot !== null && 'participants' in entry.snapshot;
}

function isSettlementSnapshot(
  entry: ActivityEntry,
): entry is ActivityEntry & { snapshot: SettlementSnapshot } {
  return entry.snapshot !== null && 'fromUserId' in entry.snapshot;
}

function shortNote(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    return '(no note)';
  }
  return trimmed.length > 24 ? `${trimmed.slice(0, 24)}…` : trimmed;
}

function summarizeExpenseChanges(entry: ActivityEntry): string {
  const changes = entry.changes;
  if (!changes) {
    return '';
  }
  const parts: string[] = [];

  const amount = changes.amountPaise;
  if (amount && typeof amount.from === 'number' && typeof amount.to === 'number') {
    parts.push(`${formatPaise(amount.from)} → ${formatPaise(amount.to)}`);
  }
  if (changes.paidById) {
    parts.push('payer changed');
  }
  const participants = changes.participants;
  if (participants) {
    parts.push(
      Array.isArray(participants.from) && Array.isArray(participants.to)
        ? `sharers ${participants.from.length} → ${participants.to.length}`
        : 'sharers changed',
    );
  }
  if (changes.shares) {
    parts.push('shares changed');
  }
  const category = changes.category;
  if (category && typeof category.from === 'string' && typeof category.to === 'string') {
    parts.push(`${labelOfCategory(category.from)} → ${labelOfCategory(category.to)}`);
  }
  const note = changes.note;
  if (note && typeof note.from === 'string' && typeof note.to === 'string') {
    parts.push(`“${shortNote(note.from)}” → “${shortNote(note.to)}”`);
  }
  const happenedOn = changes.happenedOn;
  if (happenedOn && typeof happenedOn.from === 'string' && typeof happenedOn.to === 'string') {
    parts.push(`${formatDateLabel(happenedOn.from)} → ${formatDateLabel(happenedOn.to)}`);
  }

  return parts.join(' · ');
}

function summarizeSettlementChanges(entry: ActivityEntry): string {
  const changes = entry.changes;
  if (!changes) {
    return '';
  }
  const parts: string[] = [];

  const amount = changes.amountPaise;
  if (amount && typeof amount.from === 'number' && typeof amount.to === 'number') {
    parts.push(`${formatPaise(amount.from)} → ${formatPaise(amount.to)}`);
  }
  if (changes.fromUserId) {
    parts.push('payer changed');
  }
  if (changes.toUserId) {
    parts.push('recipient changed');
  }
  const paidOn = changes.paidOn;
  if (paidOn && typeof paidOn.from === 'string' && typeof paidOn.to === 'string') {
    parts.push(`${formatDateLabel(paidOn.from)} → ${formatDateLabel(paidOn.to)}`);
  }
  const note = changes.note;
  if (note && typeof note.from === 'string' && typeof note.to === 'string') {
    parts.push(`“${shortNote(note.from)}” → “${shortNote(note.to)}”`);
  }
  if (changes.utr) {
    parts.push('UTR changed');
  }

  if (changes.expenseId) {
    parts.push('linked expense changed');
  }

  return parts.join(' · ');
}

export function ActivityRow({
  entry,
  actorLabel,
  ledgerTag,
}: {
  entry: ActivityEntry;
  actorLabel: string;
  ledgerTag?: LedgerTag;
}) {
  const expenseSnapshot = isExpenseSnapshot(entry) ? entry.snapshot : null;
  const settlementSnapshot = isSettlementSnapshot(entry) ? entry.snapshot : null;
  const snapshot = expenseSnapshot ?? settlementSnapshot;
  const titleName = expenseSnapshot
    ? expenseSnapshot.note.trim() || labelOfCategory(expenseSnapshot.category)
    : 'settlement';
  const verb = entry.action === 'deleted' ? 'deleted' : 'edited';
  const meta = settlementSnapshot
    ? entry.action === 'deleted'
      ? `${formatPaise(settlementSnapshot.amountPaise)} · ${shortNote(settlementSnapshot.note)}`
      : summarizeSettlementChanges(entry) || 'Settlement changed'
    : entry.action === 'deleted' && expenseSnapshot
      ? `${formatPaise(expenseSnapshot.amountPaise)} · ${labelOfCategory(expenseSnapshot.category)} · paid by ${expenseSnapshot.paidByName}`
      : summarizeExpenseChanges(entry) || 'Expense changed';

  return (
    <View style={styles.row}>
      <View style={[styles.iconBox, entry.action === 'deleted' && styles.iconBoxDeleted]}>
        <SymbolView
          name={
            entry.action === 'deleted'
              ? { ios: 'trash', android: 'delete' }
              : { ios: 'pencil', android: 'edit' }
          }
          size={19}
          tintColor={entry.action === 'deleted' ? colors.youOwe : colors.tagInkOnButter}
        />
      </View>
      <View style={styles.grow}>
        <View style={styles.noteLine}>
          <Text numberOfLines={1} style={styles.note}>
            {expenseSnapshot
              ? `${actorLabel} ${verb} ${titleName}`
              : `${actorLabel} ${verb} a settlement`}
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
        <Text style={styles.meta}>{meta}</Text>
      </View>
      {snapshot ? <Text style={styles.amount}>{formatPaise(snapshot.amountPaise)}</Text> : null}
    </View>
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
    color: colors.inkMuted,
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
  iconBoxDeleted: {
    backgroundColor: colors.surface,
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
