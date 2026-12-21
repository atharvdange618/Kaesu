import { useAuth } from '@clerk/expo';
import DateTimePicker from '@react-native-community/datetimepicker';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ConfirmDialog } from '@/components/ConfirmDialog';
import { KaesuBrand } from '@/components/KaesuBrand';
import { LoadingScreen } from '@/components/LoadingScreen';
import { colors, fontSize, radius, spacing } from '@/constants/theme';
import {
  ApiClientError,
  createApiClient,
  resolveApiBaseUrl,
  type LedgerMember,
  type Settlement,
} from '@/lib/api';
import {
  formatDateLabel,
  formatPaise,
  paiseToRupeeText,
  parseAmountToPaise,
  toDateString,
} from '@/lib/format';
import { ledgerErrorMessage, useLedgerData } from '@/lib/ledger-data';
import { goHome } from '@/lib/navigation';

const apiBaseUrl = resolveApiBaseUrl(process.env.EXPO_PUBLIC_API_URL, Platform.OS);

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? '';
}

export default function EditSettlement() {
  const { getToken, isLoaded, isSignedIn } = useAuth();
  const params = useLocalSearchParams<{
    ledgerId?: string | string[];
    settlementId?: string | string[];
  }>();
  const ledgerId = firstParam(params.ledgerId);
  const settlementId = firstParam(params.settlementId);

  if (!isLoaded) {
    return (
      <LoadingScreen
        title="Getting your account ready"
        description="Checking your sign-in before opening this settlement."
        tip="Settlement edits stay in the activity feed."
      />
    );
  }

  if (!isSignedIn) {
    return (
      <Redirect
        href={{
          pathname: '/sign-in',
          params: {
            redirect: `/settlements/edit?ledgerId=${encodeURIComponent(ledgerId)}&settlementId=${encodeURIComponent(settlementId)}`,
          },
        }}
      />
    );
  }

  return (
    <SettlementEdit
      key={`${ledgerId}.${settlementId}`}
      ledgerId={ledgerId}
      settlementId={settlementId}
      getToken={getToken}
    />
  );
}

function SettlementEdit({
  ledgerId,
  settlementId,
  getToken,
}: {
  ledgerId: string;
  settlementId: string;
  getToken: () => Promise<string | null>;
}) {
  const router = useRouter();
  const ledgerData = useLedgerData();
  const insets = useSafeAreaInsets();

  const [members, setMembers] = useState<LedgerMember[]>([]);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const [fromUserId, setFromUserId] = useState('');
  const [toUserId, setToUserId] = useState('');
  const [amountText, setAmountText] = useState('');
  const [paidOn, setPaidOn] = useState<Date>(() => new Date());
  const [maximumDate] = useState<Date>(() => new Date());
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [utr, setUtr] = useState('');
  const [note, setNote] = useState('');
  const [touchedAmount, setTouchedAmount] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const paramsValid = Boolean(ledgerId && settlementId);

  useEffect(() => {
    if (!paramsValid) {
      return;
    }
    let cancelled = false;
    const load = async (): Promise<void> => {
      const client = createApiClient({ baseUrl: apiBaseUrl, getToken });
      const [detail, settlements] = await Promise.all([
        client.getLedger(ledgerId),
        client.getSettlements(ledgerId),
      ]);
      if (cancelled) {
        return;
      }
      const settlement: Settlement | undefined = settlements.find(
        (candidate) => candidate.id === settlementId,
      );
      if (!settlement) {
        setLoadError('This settlement is no longer there. It may have been deleted.');
        setLoadState('error');
        return;
      }
      setMembers(detail.members);
      setFromUserId(settlement.fromUserId);
      setToUserId(settlement.toUserId);
      setAmountText(paiseToRupeeText(settlement.amountPaise));
      setPaidOn(new Date(`${settlement.paidOn}T00:00:00`));
      setUtr(settlement.utr ?? '');
      setNote(settlement.note);
      setLoadState('ready');
    };
    void load().catch((error: unknown) => {
      if (!cancelled) {
        setLoadError(ledgerErrorMessage(error));
        setLoadState('error');
      }
    });
    return () => {
      cancelled = true;
    };
  }, [getToken, ledgerId, settlementId, attempt, paramsValid]);

  const nameOf = (userId: string): string =>
    members.find((member) => member.userId === userId)?.name ?? userId;
  const labelOf = (userId: string): string => (userId ? nameOf(userId) : 'someone');
  const amountPaise = parseAmountToPaise(amountText);
  const amountInvalid = amountPaise === null || amountPaise <= 0;
  const peopleInvalid = fromUserId !== '' && toUserId !== '' && fromUserId === toUserId;

  const handleSave = async (): Promise<void> => {
    if (amountInvalid) {
      setErrorMessage('Enter an amount greater than zero.');
      return;
    }
    if (!fromUserId || !toUserId) {
      setErrorMessage('Pick who paid and who received it.');
      return;
    }
    if (fromUserId === toUserId) {
      setErrorMessage('A settlement needs two different people.');
      return;
    }
    const trimmedUtr = utr.trim();
    setErrorMessage(null);
    setSubmitting(true);
    try {
      const client = createApiClient({ baseUrl: apiBaseUrl, getToken });
      await client.updateSettlement(ledgerId, settlementId, {
        fromUserId,
        toUserId,
        amountPaise: amountPaise,
        paidOn: toDateString(paidOn),
        note: note.trim(),
        ...(trimmedUtr ? { utr: trimmedUtr } : {}),
      });
      ledgerData.forceRefresh();
      goHome(router);
    } catch (error) {
      if (error instanceof ApiClientError && error.status === 401) {
        setErrorMessage('Your session has expired. Sign out and sign in again.');
      } else if (error instanceof ApiClientError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage('Something went wrong while saving. Try again.');
      }
      setSubmitting(false);
    }
  };

  const handleDelete = async (): Promise<void> => {
    setErrorMessage(null);
    setDeleting(true);
    try {
      const client = createApiClient({ baseUrl: apiBaseUrl, getToken });
      await client.deleteSettlement(ledgerId, settlementId);
      ledgerData.forceRefresh();
      setConfirmDelete(false);
      goHome(router);
    } catch (error) {
      setConfirmDelete(false);
      if (error instanceof ApiClientError && error.status === 401) {
        setErrorMessage('Your session has expired. Sign out and sign in again.');
      } else if (error instanceof ApiClientError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage('Something went wrong while deleting. Try again.');
      }
      setDeleting(false);
    }
  };

  if (!paramsValid) {
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <KaesuBrand textStyle={styles.title} />
        <View style={styles.card}>
          <Text style={styles.bodyText}>
            This settlement link is incomplete. Open it from Activity.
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

  if (loadState === 'loading') {
    return (
      <LoadingScreen
        title="Opening the settlement"
        variant="skeleton"
        description="Loading the payment details and ledger members."
        tip="Saving an edit records the old and new values in Activity."
      />
    );
  }

  if (loadState === 'error') {
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <KaesuBrand textStyle={styles.title} />
        <View style={styles.card}>
          <Text style={styles.bodyText}>{loadError}</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Retry loading the settlement"
          onPress={() => {
            setLoadState('loading');
            setLoadError(null);
            setAttempt((value) => value + 1);
          }}
          style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
        >
          <Text style={styles.primaryButtonText}>Try again</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back to your ledger"
          onPress={() => goHome(router)}
          style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
        >
          <Text style={styles.secondaryButtonText}>Back to your ledger</Text>
        </Pressable>
      </ScrollView>
    );
  }

  const busy = submitting || deleting;

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing.xl }]}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.header}>
        <KaesuBrand textStyle={styles.title} />
        <Text style={styles.subtitle}>Edit settlement</Text>
      </View>

      <View style={styles.summaryCard}>
        <Text style={styles.bodyText}>
          {labelOf(fromUserId)} paid {labelOf(toUserId)}
        </Text>
        <Text style={styles.summaryAmount}>
          {!amountInvalid ? formatPaise(amountPaise) : 'Enter an amount'}
        </Text>
      </View>

      <View style={styles.section}>
        <Text style={styles.fieldLabel}>Who paid</Text>
        <View style={styles.chipRow}>
          {members.map((member) => {
            const selected = member.userId === fromUserId;
            return (
              <Pressable
                key={member.userId}
                accessibilityRole="radio"
                accessibilityLabel={`${member.name} paid`}
                accessibilityState={{ selected, disabled: busy }}
                disabled={busy}
                onPress={() => setFromUserId(member.userId)}
                style={[
                  styles.memberChip,
                  selected && styles.memberChipSelected,
                  busy && styles.busyButton,
                ]}
              >
                <Text style={[styles.memberChipText, selected && styles.memberChipTextSelected]}>
                  {member.name}
                  {member.status === 'former' ? ' (former)' : ''}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={styles.section}>
        <Text style={styles.fieldLabel}>Who received it</Text>
        <View style={styles.chipRow}>
          {members.map((member) => {
            const selected = member.userId === toUserId;
            return (
              <Pressable
                key={member.userId}
                accessibilityRole="radio"
                accessibilityLabel={`${member.name} received`}
                accessibilityState={{ selected, disabled: busy }}
                disabled={busy}
                onPress={() => setToUserId(member.userId)}
                style={[
                  styles.memberChip,
                  selected && styles.memberChipSelected,
                  busy && styles.busyButton,
                ]}
              >
                <Text style={[styles.memberChipText, selected && styles.memberChipTextSelected]}>
                  {member.name}
                  {member.status === 'former' ? ' (former)' : ''}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {peopleInvalid ? (
          <Text accessibilityRole="alert" style={styles.errorText}>
            A settlement needs two different people.
          </Text>
        ) : null}
      </View>

      <View style={styles.section}>
        <Text style={styles.fieldLabel}>Amount paid</Text>
        <TextInput
          accessibilityLabel="Amount paid in rupees"
          editable={!busy}
          keyboardType="decimal-pad"
          onBlur={() => setTouchedAmount(true)}
          onChangeText={setAmountText}
          placeholder="0"
          placeholderTextColor={colors.inkMuted}
          style={styles.amountInput}
          value={amountText}
        />
        {touchedAmount && amountInvalid ? (
          <Text accessibilityRole="alert" style={styles.errorText}>
            Enter an amount greater than zero.
          </Text>
        ) : null}
      </View>

      <View style={styles.section}>
        <Text style={styles.heading}>Paid on</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Change the paid date"
          disabled={busy}
          onPress={() => setShowDatePicker(true)}
          style={({ pressed }) => [styles.dateButton, pressed && styles.pressed]}
        >
          <Text style={styles.bodyText}>{formatDateLabel(toDateString(paidOn))}</Text>
          <Text style={styles.linkText}>Change</Text>
        </Pressable>
        {showDatePicker ? (
          <DateTimePicker
            mode="date"
            value={paidOn}
            maximumDate={maximumDate}
            onChange={(_event, date) => {
              setShowDatePicker(false);
              if (date) {
                setPaidOn(date);
              }
            }}
          />
        ) : null}
      </View>

      <View style={styles.section}>
        <Text style={styles.fieldLabel}>UTR reference (optional)</Text>
        <TextInput
          accessibilityLabel="UTR reference"
          autoCapitalize="characters"
          autoCorrect={false}
          editable={!busy}
          maxLength={64}
          onChangeText={setUtr}
          placeholder="From your UPI app"
          placeholderTextColor={colors.inkMuted}
          style={styles.input}
          value={utr}
        />
        <Text style={styles.fieldLabel}>Note (optional)</Text>
        <TextInput
          accessibilityLabel="Settlement note"
          editable={!busy}
          maxLength={280}
          onChangeText={setNote}
          placeholder="Part payment for December rent"
          placeholderTextColor={colors.inkMuted}
          style={styles.input}
          value={note}
        />
      </View>

      {errorMessage ? (
        <Text accessibilityRole="alert" style={styles.errorText}>
          {errorMessage}
        </Text>
      ) : null}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Save settlement changes"
        disabled={busy || peopleInvalid}
        onPress={() => void handleSave()}
        style={({ pressed }) => [
          styles.primaryButton,
          pressed && styles.pressed,
          (submitting || peopleInvalid) && styles.busyButton,
        ]}
      >
        <Text style={styles.primaryButtonText}>{submitting ? 'Saving…' : 'Save changes'}</Text>
      </Pressable>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Delete settlement"
        disabled={busy}
        onPress={() => setConfirmDelete(true)}
        style={({ pressed }) => [
          styles.dangerButton,
          pressed && styles.pressed,
          deleting && styles.busyButton,
        ]}
      >
        <Text style={styles.dangerButtonText}>{deleting ? 'Deleting…' : 'Delete settlement'}</Text>
      </Pressable>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Cancel and go back"
        disabled={busy}
        hitSlop={8}
        onPress={() => goHome(router)}
        style={styles.linkButton}
      >
        <Text style={styles.linkText}>Cancel</Text>
      </Pressable>

      <ConfirmDialog
        visible={confirmDelete}
        title="Delete this settlement?"
        message="It will be removed from balances. Its full snapshot stays in Activity."
        confirmLabel="Delete settlement"
        destructive
        confirmBusy={deleting}
        busyLabel="Deleting…"
        onConfirm={() => void handleDelete()}
        onCancel={() => setConfirmDelete(false)}
      />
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
  header: {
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
  bodyText: {
    color: colors.ink,
    fontSize: fontSize.body,
  },
  heading: {
    color: colors.ink,
    fontSize: fontSize.heading,
    fontWeight: '600',
  },
  fieldLabel: {
    color: colors.ink,
    fontSize: fontSize.body,
    fontWeight: '600',
  },
  section: {
    gap: spacing.sm,
  },
  summaryCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    gap: spacing.sm,
    padding: spacing.lg,
  },
  summaryAmount: {
    color: colors.ink,
    fontSize: fontSize.amount,
    fontVariant: ['tabular-nums'],
    fontWeight: '700',
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  memberChip: {
    alignItems: 'center',
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderRadius: radius.pill,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  memberChipSelected: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  memberChipText: {
    color: colors.ink,
    fontSize: fontSize.body,
    fontWeight: '600',
  },
  memberChipTextSelected: {
    color: colors.card,
  },
  amountInput: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderRadius: radius.card,
    borderWidth: 1,
    color: colors.ink,
    fontSize: fontSize.amount,
    fontVariant: ['tabular-nums'],
    fontWeight: '700',
    minHeight: 56,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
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
  dateButton: {
    alignItems: 'center',
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderRadius: radius.card,
    borderWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    minHeight: 48,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  linkText: {
    color: colors.accent,
    fontSize: fontSize.body,
    fontWeight: '600',
  },
  linkButton: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
  },
  card: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderRadius: radius.card,
    borderWidth: 1,
    padding: spacing.md,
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
    color: colors.accent,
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
