import { useAuth } from '@clerk/expo';
import { Redirect, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ConfirmDialog } from '@/components/ConfirmDialog';
import { ActivityRow } from '@/components/ActivityRow';
import { KaesuBrand } from '@/components/KaesuBrand';
import { LoadingScreen } from '@/components/LoadingScreen';
import { colors, fontSize, radius, spacing } from '@/constants/theme';
import { ApiClientError, createApiClient, resolveApiBaseUrl, type LedgerMember } from '@/lib/api';
import { labelOfCategory } from '@/lib/categories';
import { formatDateLabel, formatPaise } from '@/lib/format';
import { useLedgerData } from '@/lib/ledger-data';
import { goHome } from '@/lib/navigation';
import { expenseProgressLabel, trackExpense } from '@/lib/settlement-tracking';

const apiBaseUrl = resolveApiBaseUrl(process.env.EXPO_PUBLIC_API_URL, Platform.OS);

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? '';
}

function actionErrorMessage(error: unknown): string {
  if (error instanceof ApiClientError) {
    if (error.status === 401) {
      return 'Your session has expired. Sign out and sign in again.';
    }
    return error.message;
  }
  return 'Something went wrong while saving. Try again.';
}

export default function DetailsScreen() {
  const { getToken, isLoaded, isSignedIn, userId } = useAuth();
  const params = useLocalSearchParams<{
    kind?: string | string[];
    ledgerId?: string | string[];
    id?: string | string[];
  }>();
  const kind = firstParam(params.kind);
  const ledgerId = firstParam(params.ledgerId);
  const entryId = firstParam(params.id);

  if (!isLoaded) {
    return (
      <LoadingScreen
        title="Getting your account ready"
        description="Checking your sign-in before opening this entry."
        tip="Details stay read-only; edits open in their own form."
      />
    );
  }

  if (!isSignedIn) {
    return <Redirect href="/sign-in" />;
  }

  const validKind = kind === 'expense' || kind === 'settlement';
  if (!validKind || !ledgerId || !entryId) {
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <KaesuBrand textStyle={styles.brand} />
        <View style={styles.card}>
          <Text style={styles.bodyText}>This entry link is incomplete. Open it from a ledger.</Text>
        </View>
        <BackToHomeButton />
      </ScrollView>
    );
  }

  return (
    <DetailsContent
      key={`${kind}.${ledgerId}.${entryId}`}
      kind={kind}
      ledgerId={ledgerId}
      entryId={entryId}
      currentUserId={userId ?? ''}
      getToken={getToken}
    />
  );
}

function DetailsContent({
  kind,
  ledgerId,
  entryId,
  currentUserId,
  getToken,
}: {
  kind: 'expense' | 'settlement';
  ledgerId: string;
  entryId: string;
  currentUserId: string;
  getToken: () => Promise<string | null>;
}) {
  const router = useRouter();
  const ledgerData = useLedgerData();
  const insets = useSafeAreaInsets();
  const ready = ledgerData.state.kind === 'ready' ? ledgerData.state.data : null;

  const [members, setMembers] = useState<LedgerMember[]>([]);
  const ledgerMembers = ready?.ledger.id === ledgerId ? ready.members : members;
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async (): Promise<void> => {
      const client = createApiClient({ baseUrl: apiBaseUrl, getToken });
      const detail = await client.getLedger(ledgerId);
      if (!cancelled) {
        setMembers(detail.members);
      }
    };
    void load().catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [getToken, ledgerId]);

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
        title="Opening the entry"
        variant="skeleton"
        description="Bringing in the latest payments and ledger members."
        tip="Expenses show who has paid their share."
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
          accessibilityLabel="Retry loading the entry"
          onPress={ledgerData.retry}
          style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
        >
          <Text style={styles.primaryButtonText}>Try again</Text>
        </Pressable>
      </ScrollView>
    );
  }

  if (ledgerData.state.kind === 'no-ledger' || !ready) {
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <KaesuBrand textStyle={styles.brand} />
        <View style={styles.card}>
          <Text style={styles.bodyText}>This ledger is no longer available.</Text>
        </View>
        <BackToHomeButton />
      </ScrollView>
    );
  }

  const expense =
    kind === 'expense'
      ? ready.allExpenses.find((item) => item.id === entryId && item.ledgerId === ledgerId)
      : undefined;
  const settlement =
    kind === 'settlement'
      ? ready.allSettlements.find((item) => item.id === entryId && item.ledgerId === ledgerId)
      : undefined;
  const entry = expense ?? settlement;

  if (!entry) {
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <KaesuBrand textStyle={styles.brand} />
        <View style={styles.card}>
          <Text style={styles.bodyText}>
            This {kind} is no longer there. It may have been deleted.
          </Text>
        </View>
        <BackToHomeButton />
      </ScrollView>
    );
  }

  const ledgerName =
    ready.ledgers.find((ledger) => ledger.id === ledgerId)?.name ?? ready.ledger.name;
  const ledgerSummary = ready.ledgers.find((ledger) => ledger.id === ledgerId);
  const myStatus = ledgerSummary?.status;

  const knownNames = new Map<string, string>();
  for (const item of ready.allExpenses) {
    if (item.ledgerId === ledgerId && item.paidByName.trim()) {
      knownNames.set(item.paidById, item.paidByName);
    }
  }
  for (const item of ready.allSettlements) {
    if (item.ledgerId !== ledgerId) {
      continue;
    }
    knownNames.set(item.fromUserId, item.fromUserName);
    knownNames.set(item.toUserId, item.toUserName);
  }
  for (const member of ledgerMembers) {
    knownNames.set(member.userId, member.name);
  }
  const displayName = (userId: string): string =>
    userId === currentUserId ? 'You' : (knownNames.get(userId) ?? 'Member');

  const handleDelete = async (): Promise<void> => {
    setActionError(null);
    setDeleting(true);
    try {
      const client = createApiClient({ baseUrl: apiBaseUrl, getToken });
      if (expense) {
        await client.deleteExpense(ledgerId, expense.id);
      } else {
        await client.deleteSettlement(ledgerId, entryId);
      }
      setConfirmDelete(false);
      ledgerData.forceRefresh();
      goHome(router);
    } catch (error) {
      setConfirmDelete(false);
      setActionError(actionErrorMessage(error));
      setDeleting(false);
    }
  };

  const canEditExpense = expense !== undefined && myStatus === 'active';
  const canEditSettlement =
    settlement !== undefined &&
    (myStatus === 'active' ||
      settlement.fromUserId === currentUserId ||
      settlement.toUserId === currentUserId);
  const canDelete = expense ? canEditExpense : canEditSettlement;
  const busy = deleting;

  const tracking = expense ? trackExpense(expense, ready.allSettlements) : null;
  const linkedPayments = tracking?.linkedSettlements ?? [];
  const myShare = tracking?.shares.find((share) => share.userId === currentUserId);
  const history = ready.allActivity.filter(
    (item) =>
      item.ledgerId === ledgerId &&
      item.entityType === kind &&
      item.entityId === entryId &&
      item.action === 'updated',
  );
  const linkedExpense = settlement?.expenseId
    ? ready.allExpenses.find(
        (item) => item.id === settlement.expenseId && item.ledgerId === ledgerId,
      )
    : undefined;
  const linkedExpenseMissing = Boolean(settlement?.expenseId && !linkedExpense);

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
        <Text style={styles.title}>{expense ? 'Expense details' : 'Settlement details'}</Text>
        <Text style={styles.subtitle}>{ledgerName}</Text>
      </View>

      {expense ? (
        <>
          <View style={styles.summaryCard}>
            <Text style={styles.summaryLabel}>
              {expense.note.trim() ? expense.note : labelOfCategory(expense.category)}
            </Text>
            <Text style={styles.summaryAmount}>{formatPaise(expense.amountPaise)}</Text>
            <Text style={styles.summaryMeta}>
              {labelOfCategory(expense.category)} · {formatDateLabel(expense.happenedOn)}
            </Text>
          </View>

          <View style={styles.section}>
            <Text style={styles.heading}>Details</Text>
            <View style={styles.card}>
              <InfoRow label="Paid by" value={displayName(expense.paidById)} />
              <InfoRow label="Date" value={formatDateLabel(expense.happenedOn)} />
              <InfoRow label="Category" value={labelOfCategory(expense.category)} />
              <InfoRow label="Note" value={expense.note.trim() || 'No note'} />
              {tracking ? (
                <InfoRow
                  label="Shares paid"
                  value={expenseProgressLabel(tracking) ?? 'No one else owes a share'}
                />
              ) : null}
            </View>
          </View>

          <View style={styles.section}>
            <Text style={styles.heading}>Who has paid</Text>
            <View style={styles.card}>
              {tracking?.shares.map((share) => {
                const name = displayName(share.userId);
                const status = share.isPayer
                  ? `Paid the bill · own share ${formatPaise(share.sharePaise)}`
                  : share.fullyPaid
                    ? `Paid ${formatPaise(share.sharePaise)}`
                    : share.paidPaise > 0
                      ? `Paid ${formatPaise(share.paidPaise)} of ${formatPaise(share.sharePaise)} · ${formatPaise(share.remainingPaise)} left`
                      : `Unpaid · ${formatPaise(share.sharePaise)}`;
                return (
                  <View key={share.userId} style={styles.shareRow}>
                    <View style={styles.grow}>
                      <Text style={styles.rowTitle}>{name}</Text>
                      <Text
                        style={[
                          styles.meta,
                          !share.isPayer && (share.fullyPaid ? styles.paidText : styles.unpaidText),
                        ]}
                      >
                        {status}
                      </Text>
                    </View>
                    <Text style={styles.rowAmount}>{formatPaise(share.sharePaise)}</Text>
                  </View>
                );
              })}
            </View>
          </View>

          <View style={styles.section}>
            <Text style={styles.heading}>Linked payments</Text>
            <Text style={styles.mutedText}>
              Only payments recorded against this expense count toward its shares. Ledger-wide
              settlements already count in your balance.
            </Text>
            {linkedPayments.length === 0 ? (
              <View style={styles.card}>
                <Text style={styles.mutedText}>
                  No payments have been marked against this expense yet.
                </Text>
              </View>
            ) : (
              linkedPayments.map((payment) => (
                <Pressable
                  key={payment.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Open payment of ${formatPaise(payment.amountPaise)} from ${displayName(payment.fromUserId)}`}
                  onPress={() =>
                    router.push(
                      `/details?kind=settlement&ledgerId=${encodeURIComponent(ledgerId)}&id=${encodeURIComponent(payment.id)}` as Href,
                    )
                  }
                  style={({ pressed }) => [
                    styles.card,
                    styles.paymentRow,
                    pressed && styles.pressed,
                  ]}
                >
                  <View style={styles.grow}>
                    <Text style={styles.rowTitle}>
                      {displayName(payment.fromUserId)} paid {displayName(payment.toUserId)}
                    </Text>
                    <Text style={styles.meta}>
                      {formatDateLabel(payment.paidOn)}
                      {payment.utr ? ` · UTR ${payment.utr}` : ''}
                    </Text>
                    {payment.note.trim() ? <Text style={styles.meta}>{payment.note}</Text> : null}
                  </View>
                  <Text style={styles.rowAmount}>{formatPaise(payment.amountPaise)}</Text>
                </Pressable>
              ))
            )}
          </View>

          {ledgerSummary?.createdById &&
          myShare &&
          !myShare.isPayer &&
          myShare.remainingPaise > 0 ? (
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              onPress={() =>
                router.push({
                  pathname: '/settlements/new',
                  params: {
                    ledgerId,
                    expenseId: expense.id,
                    fromId: currentUserId,
                    toId: expense.paidById,
                    amountPaise: myShare.remainingPaise,
                  },
                })
              }
              style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
            >
              <Text style={styles.primaryButtonText}>Record a payment toward your share</Text>
            </Pressable>
          ) : null}
        </>
      ) : null}

      {settlement ? (
        <>
          <View style={styles.summaryCard}>
            <Text style={styles.summaryLabel}>
              {displayName(settlement.fromUserId)} paid {displayName(settlement.toUserId)}
            </Text>
            <Text style={styles.summaryAmount}>{formatPaise(settlement.amountPaise)}</Text>
            <Text style={styles.summaryMeta}>{formatDateLabel(settlement.paidOn)}</Text>
          </View>

          <View style={styles.section}>
            <Text style={styles.heading}>Details</Text>
            <View style={styles.card}>
              <InfoRow label="From" value={displayName(settlement.fromUserId)} />
              <InfoRow label="To" value={displayName(settlement.toUserId)} />
              <InfoRow label="Paid on" value={formatDateLabel(settlement.paidOn)} />
              <InfoRow label="Note" value={settlement.note.trim() || 'No note'} />
              <InfoRow label="UTR" value={settlement.utr ?? 'Not added'} />
            </View>
          </View>

          <View style={styles.section}>
            <Text style={styles.heading}>Linked expense</Text>
            {linkedExpense ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Open linked expense ${linkedExpense.note || labelOfCategory(linkedExpense.category)}`}
                onPress={() =>
                  router.push(
                    `/details?kind=expense&ledgerId=${encodeURIComponent(ledgerId)}&id=${encodeURIComponent(linkedExpense.id)}` as Href,
                  )
                }
                style={({ pressed }) => [styles.card, styles.paymentRow, pressed && styles.pressed]}
              >
                <View style={styles.grow}>
                  <Text style={styles.rowTitle}>
                    {linkedExpense.note.trim() || labelOfCategory(linkedExpense.category)}
                  </Text>
                  <Text style={styles.meta}>
                    Paid by {displayName(linkedExpense.paidById)} ·{' '}
                    {formatDateLabel(linkedExpense.happenedOn)}
                  </Text>
                </View>
                <Text style={styles.rowAmount}>{formatPaise(linkedExpense.amountPaise)}</Text>
              </Pressable>
            ) : (
              <View style={styles.card}>
                <Text style={styles.mutedText}>
                  {settlement.expenseId
                    ? 'The linked expense was deleted. Restore it before editing this payment.'
                    : 'This payment is not linked to an expense.'}
                </Text>
              </View>
            )}
          </View>
        </>
      ) : null}

      <View style={styles.section}>
        <Text style={styles.heading}>Edit history</Text>
        {history.length > 0 ? (
          history.map((item) => (
            <ActivityRow
              key={item.id}
              entry={item}
              actorLabel={item.actorId === currentUserId ? 'You' : item.actorName}
            />
          ))
        ) : (
          <Text style={styles.mutedText}>No edits yet.</Text>
        )}
      </View>

      {actionError ? (
        <Text accessibilityRole="alert" style={styles.errorText}>
          {actionError}
        </Text>
      ) : null}

      {expense ? (
        <View style={styles.actions}>
          {canEditExpense ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Edit expense"
              disabled={busy}
              onPress={() =>
                router.push(
                  `/expenses/new?ledgerId=${encodeURIComponent(ledgerId)}&expenseId=${encodeURIComponent(expense.id)}` as Href,
                )
              }
              style={({ pressed }) => [
                styles.primaryButton,
                pressed && styles.pressed,
                busy && styles.busyButton,
              ]}
            >
              <Text style={styles.primaryButtonText}>Edit expense</Text>
            </Pressable>
          ) : (
            <Text style={styles.mutedText}>
              {myStatus === 'former'
                ? 'Former members can view this expense but cannot edit it.'
                : 'Only active members can edit this expense.'}
            </Text>
          )}
          {canDelete ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Delete expense"
              disabled={busy}
              onPress={() => {
                setActionError(null);
                setConfirmDelete(true);
              }}
              style={({ pressed }) => [
                styles.dangerButton,
                pressed && styles.pressed,
                busy && styles.busyButton,
              ]}
            >
              <Text style={styles.dangerButtonText}>
                {deleting ? 'Deleting…' : 'Delete expense'}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {settlement ? (
        <View style={styles.actions}>
          {canEditSettlement ? (
            <>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Edit settlement"
                disabled={busy || linkedExpenseMissing}
                onPress={() =>
                  router.push(
                    `/settlements/edit?ledgerId=${encodeURIComponent(ledgerId)}&settlementId=${encodeURIComponent(settlement.id)}` as Href,
                  )
                }
                style={({ pressed }) => [
                  styles.primaryButton,
                  pressed && styles.pressed,
                  (busy || linkedExpenseMissing) && styles.busyButton,
                ]}
              >
                <Text style={styles.primaryButtonText}>Edit settlement</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Delete settlement"
                disabled={busy}
                onPress={() => {
                  setActionError(null);
                  setConfirmDelete(true);
                }}
                style={({ pressed }) => [
                  styles.dangerButton,
                  pressed && styles.pressed,
                  busy && styles.busyButton,
                ]}
              >
                <Text style={styles.dangerButtonText}>
                  {deleting ? 'Deleting…' : 'Delete settlement'}
                </Text>
              </Pressable>
            </>
          ) : (
            <Text style={styles.mutedText}>
              This payment belongs to other members, so you can view it but not change it.
            </Text>
          )}
        </View>
      ) : null}

      <ConfirmDialog
        visible={confirmDelete}
        title={expense ? 'Delete this expense?' : 'Delete this settlement?'}
        message={
          expense
            ? 'The expense comes out of balances. Any payments already recorded still count. The expense stays in Activity.'
            : 'It will be removed from balances. Its full snapshot stays in Activity.'
        }
        confirmLabel={expense ? 'Delete expense' : 'Delete settlement'}
        destructive
        confirmBusy={deleting}
        busyLabel="Deleting…"
        onConfirm={() => void handleDelete()}
        onCancel={() => {
          if (!deleting) {
            setConfirmDelete(false);
          }
        }}
      />
    </ScrollView>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.infoRow}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue}>{value}</Text>
    </View>
  );
}

function BackToHomeButton() {
  const router = useRouter();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Back to your ledger"
      onPress={() => goHome(router)}
      style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
    >
      <Text style={styles.primaryButtonText}>Back to your ledger</Text>
    </Pressable>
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
  summaryCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    gap: spacing.sm,
    padding: spacing.lg,
  },
  summaryLabel: {
    color: colors.ink,
    fontSize: fontSize.body,
    fontWeight: '600',
  },
  summaryAmount: {
    color: colors.ink,
    fontSize: fontSize.amount,
    fontVariant: ['tabular-nums'],
    fontWeight: '700',
  },
  summaryMeta: {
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
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderRadius: radius.card,
    borderWidth: 1,
    padding: spacing.md,
  },
  bodyText: {
    color: colors.ink,
    fontSize: fontSize.body,
  },
  mutedText: {
    color: colors.inkMuted,
    fontSize: fontSize.body,
  },
  infoRow: {
    flexDirection: 'row',
    gap: spacing.md,
    justifyContent: 'space-between',
    paddingVertical: spacing.xs,
  },
  infoLabel: {
    color: colors.inkMuted,
    fontSize: fontSize.body,
  },
  infoValue: {
    color: colors.ink,
    flex: 1,
    fontSize: fontSize.body,
    fontWeight: '600',
    textAlign: 'right',
  },
  shareRow: {
    alignItems: 'flex-start',
    borderTopColor: colors.border,
    borderTopWidth: 1,
    flexDirection: 'row',
    gap: spacing.md,
    justifyContent: 'space-between',
    paddingVertical: spacing.sm,
  },
  paymentRow: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: spacing.md,
    justifyContent: 'space-between',
  },
  grow: {
    flex: 1,
    minWidth: 0,
  },
  rowTitle: {
    color: colors.ink,
    fontSize: fontSize.body,
    fontWeight: '600',
  },
  rowAmount: {
    color: colors.ink,
    fontSize: fontSize.body,
    fontVariant: ['tabular-nums'],
    fontWeight: '700',
  },
  meta: {
    color: colors.inkMuted,
    fontSize: fontSize.caption,
    lineHeight: 17,
    marginTop: 2,
  },
  paidText: {
    color: colors.owedToYou,
    fontSize: fontSize.caption,
    fontWeight: '600',
    lineHeight: 17,
    marginTop: 2,
  },
  unpaidText: {
    color: colors.youOwe,
  },
  actions: {
    gap: spacing.sm,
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
  dangerButton: {
    alignItems: 'center',
    backgroundColor: colors.danger,
    borderRadius: radius.card,
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: spacing.md,
  },
  dangerButtonText: {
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
  errorText: {
    color: colors.youOwe,
    fontSize: fontSize.body,
    fontWeight: '600',
  },
});
