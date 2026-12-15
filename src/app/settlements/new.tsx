import { useAuth, useUser } from '@clerk/expo';
import DateTimePicker from '@react-native-community/datetimepicker';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { colors, fontSize, radius, spacing } from '@/constants/theme';
import { ApiClientError, createApiClient, resolveApiBaseUrl, type LedgerMember } from '@/lib/api';
import {
  formatDateLabel,
  formatPaise,
  paiseToRupeeText,
  parseAmountToPaise,
  toDateString,
} from '@/lib/format';
import { goHome } from '@/lib/navigation';
import { buildUpiPayUrl } from '@/lib/upi';

const apiBaseUrl = resolveApiBaseUrl(process.env.EXPO_PUBLIC_API_URL, Platform.OS);

function parseAmountParam(value: string | string[] | undefined): number | null {
  const raw = Array.isArray(value) ? value[0] : value;
  if (!raw) {
    return null;
  }
  const amount = Number(raw);
  return Number.isSafeInteger(amount) && amount > 0 ? amount : null;
}

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? '';
}

export default function NewSettlement() {
  const { getToken, isLoaded, isSignedIn } = useAuth();
  const params = useLocalSearchParams<{
    ledgerId?: string | string[];
    fromId?: string | string[];
    toId?: string | string[];
    amountPaise?: string | string[];
  }>();
  const ledgerId = firstParam(params.ledgerId);
  const fromId = firstParam(params.fromId);
  const toId = firstParam(params.toId);
  const amountPaise = parseAmountParam(params.amountPaise);

  if (!isLoaded) {
    return (
      <View style={[styles.screen, styles.centered]}>
        <ActivityIndicator accessibilityLabel="Loading Kaesu" color={colors.accent} />
        <Text style={styles.mutedText}>Loading Kaesu…</Text>
      </View>
    );
  }

  if (!isSignedIn) {
    return (
      <Redirect
        href={{
          pathname: '/sign-in',
          params: {
            redirect: `/settlements/new?ledgerId=${ledgerId}&fromId=${fromId}&toId=${toId}&amountPaise=${amountPaise ?? ''}`,
          },
        }}
      />
    );
  }

  return (
    <SettlementForm
      ledgerId={ledgerId}
      fromId={fromId}
      toId={toId}
      amountPaise={amountPaise}
      getToken={getToken}
    />
  );
}

function SettlementForm({
  ledgerId,
  fromId,
  toId,
  amountPaise: initialAmountPaise,
  getToken,
}: {
  ledgerId: string;
  fromId: string;
  toId: string;
  amountPaise: number | null;
  getToken: () => Promise<string | null>;
}) {
  const router = useRouter();
  const { user } = useUser();
  const currentUserId = user?.id ?? '';

  const [members, setMembers] = useState<LedgerMember[]>([]);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const [amountText, setAmountText] = useState(() =>
    initialAmountPaise ? paiseToRupeeText(initialAmountPaise) : '',
  );
  const [paidOn, setPaidOn] = useState<Date>(() => new Date());
  const [maximumDate] = useState<Date>(() => new Date());
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [utr, setUtr] = useState('');
  const [note, setNote] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [payeeUpiId, setPayeeUpiId] = useState<string | null>(null);
  const [myUpiInput, setMyUpiInput] = useState('');
  const [savingUpi, setSavingUpi] = useState(false);
  const [upiMessage, setUpiMessage] = useState<string | null>(null);

  const paramsValid = Boolean(ledgerId && fromId && toId && initialAmountPaise);

  useEffect(() => {
    if (!paramsValid) {
      return;
    }
    let cancelled = false;
    const load = async (): Promise<void> => {
      const client = createApiClient({ baseUrl: apiBaseUrl, getToken });
      const detail = await client.getLedger(ledgerId);
      if (cancelled) {
        return;
      }
      setMembers(detail.members);
      const payeeUpi = detail.members.find((member) => member.userId === toId)?.upiId ?? null;
      setPayeeUpiId(payeeUpi);
      setMyUpiInput(payeeUpi ?? '');
      setLoadState('ready');
    };
    void load().catch((error: unknown) => {
      if (!cancelled) {
        setLoadState('error');
        setLoadError(
          error instanceof ApiClientError && error.status === 401
            ? 'Your session has expired. Sign out and sign in again.'
            : error instanceof ApiClientError
              ? error.message
              : 'Something went wrong while loading the ledger. Try again.',
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [getToken, ledgerId, toId, attempt, paramsValid]);

  const nameById = new Map(members.map((member) => [member.userId, member.name]));
  const nameOf = (userId: string): string => nameById.get(userId) ?? userId;
  const labelOf = (userId: string): string => (userId === currentUserId ? 'You' : nameOf(userId));

  const amountPaise = parseAmountToPaise(amountText);

  const handlePayWithUpi = (): void => {
    if (!payeeUpiId) {
      return;
    }
    if (amountPaise === null || amountPaise <= 0) {
      setErrorMessage('Enter an amount greater than zero.');
      return;
    }
    setErrorMessage(null);
    let url: string;
    try {
      url = buildUpiPayUrl({
        upiId: payeeUpiId,
        payeeName: nameOf(toId),
        amountPaise,
        note: note.trim(),
      });
    } catch (error) {
      console.error('Building the UPI payment link failed', error);
      setErrorMessage('That amount cannot be paid over UPI. Record the payment manually.');
      return;
    }
    void Linking.openURL(url).catch((error: unknown) => {
      console.error('Opening the UPI app failed', error);
      setErrorMessage('No UPI app could open the payment. Pay another way, then record it below.');
    });
  };

  const handleSaveMyUpiId = async (): Promise<void> => {
    const value = myUpiInput.trim();
    if (!value) {
      setUpiMessage('Type your UPI ID first, like name@okbank.');
      return;
    }
    setUpiMessage(null);
    setSavingUpi(true);
    try {
      const client = createApiClient({ baseUrl: apiBaseUrl, getToken });
      const saved = await client.setMyUpiId(value);
      setPayeeUpiId(saved.upiId);
      setUpiMessage('Saved. People can now pay you from Kaesu.');
    } catch (error) {
      setUpiMessage(
        error instanceof ApiClientError ? error.message : 'Something went wrong while saving.',
      );
    } finally {
      setSavingUpi(false);
    }
  };

  const handleRecord = async (): Promise<void> => {
    if (amountPaise === null || amountPaise <= 0) {
      setErrorMessage('Enter an amount greater than zero.');
      return;
    }
    if (fromId === toId) {
      setErrorMessage('A settlement needs two different people.');
      return;
    }
    const trimmedUtr = utr.trim();
    setErrorMessage(null);
    setSubmitting(true);
    try {
      const client = createApiClient({ baseUrl: apiBaseUrl, getToken });
      await client.createSettlement(ledgerId, {
        fromUserId: fromId,
        toUserId: toId,
        amountPaise,
        paidOn: toDateString(paidOn),
        note: note.trim(),
        ...(trimmedUtr ? { utr: trimmedUtr } : {}),
      });
      goHome(router);
    } catch (error) {
      if (error instanceof ApiClientError && error.status === 401) {
        setErrorMessage('Your session has expired. Sign out and sign in again.');
      } else if (error instanceof ApiClientError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage('Something went wrong while recording. Try again.');
      }
      setSubmitting(false);
    }
  };

  if (!paramsValid) {
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <Text style={styles.title}>Kaesu</Text>
        <View style={styles.card}>
          <Text style={styles.bodyText}>
            This settle link is incomplete. Open it from a transfer on the home screen.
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
      <View style={[styles.screen, styles.centered]}>
        <ActivityIndicator accessibilityLabel="Loading the ledger" color={colors.accent} />
        <Text style={styles.mutedText}>Loading the ledger…</Text>
      </View>
    );
  }

  if (loadState === 'error') {
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <Text style={styles.title}>Kaesu</Text>
        <View style={styles.card}>
          <Text style={styles.bodyText}>{loadError}</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Retry loading the ledger"
          onPress={() => {
            setLoadState('loading');
            setAttempt((value) => value + 1);
          }}
          style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
        >
          <Text style={styles.primaryButtonText}>Try again</Text>
        </Pressable>
      </ScrollView>
    );
  }

  const peopleKnown =
    members.some((member) => member.userId === fromId) &&
    members.some((member) => member.userId === toId);

  if (!peopleKnown) {
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <Text style={styles.title}>Kaesu</Text>
        <View style={styles.card}>
          <Text style={styles.bodyText}>
            This settle link does not match anyone in this ledger. Open the transfer from the home
            screen and tap Settle again.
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

  const payeeIsMe = toId === currentUserId;

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.header}>
        <Text style={styles.title}>Kaesu</Text>
        <Text style={styles.subtitle}>Record a settlement</Text>
      </View>

      <View style={styles.summaryCard}>
        <Text style={styles.bodyText}>
          {labelOf(fromId)} pays {labelOf(toId).toLowerCase()}
        </Text>
        <Text style={styles.summaryAmount}>
          {amountPaise !== null && amountPaise > 0 ? formatPaise(amountPaise) : 'Enter an amount'}
        </Text>
      </View>

      <View style={styles.section}>
        <Text style={styles.fieldLabel}>Amount paid</Text>
        <TextInput
          accessibilityLabel="Amount paid in rupees"
          editable={!submitting}
          keyboardType="decimal-pad"
          onChangeText={setAmountText}
          placeholder="0"
          placeholderTextColor={colors.inkMuted}
          style={styles.amountInput}
          value={amountText}
        />
      </View>

      <View style={styles.section}>
        <Text style={styles.heading}>Paid on</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Change the paid date"
          disabled={submitting}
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
          editable={!submitting}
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
          editable={!submitting}
          maxLength={280}
          onChangeText={setNote}
          placeholder="Part payment for December rent"
          placeholderTextColor={colors.inkMuted}
          style={styles.input}
          value={note}
        />
      </View>

      <View style={styles.section}>
        <Text style={styles.heading}>Pay with UPI</Text>
        {payeeUpiId ? (
          <>
            <Text style={styles.mutedText}>
              {payeeIsMe ? 'You receive at' : `${nameOf(toId)} receives at`} {payeeUpiId}. Opening
              your UPI app prefilled does not record anything; record below after paying.
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Pay with UPI app"
              disabled={submitting || savingUpi}
              onPress={handlePayWithUpi}
              style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
            >
              <Text style={styles.secondaryButtonText}>Pay with UPI app</Text>
            </Pressable>
            {payeeIsMe ? (
              <>
                <Text style={styles.mutedText}>Change your UPI ID if this one is wrong.</Text>
                <TextInput
                  accessibilityLabel="Your UPI ID"
                  autoCapitalize="none"
                  autoCorrect={false}
                  editable={!savingUpi && !submitting}
                  onChangeText={setMyUpiInput}
                  placeholder="name@okbank"
                  placeholderTextColor={colors.inkMuted}
                  style={styles.input}
                  value={myUpiInput}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Save my UPI ID"
                  disabled={savingUpi || submitting}
                  onPress={() => void handleSaveMyUpiId()}
                  style={({ pressed }) => [
                    styles.secondaryButton,
                    pressed && styles.pressed,
                    savingUpi && styles.busyButton,
                  ]}
                >
                  <Text style={styles.secondaryButtonText}>
                    {savingUpi ? 'Saving…' : 'Save my UPI ID'}
                  </Text>
                </Pressable>
                {upiMessage ? <Text style={styles.mutedText}>{upiMessage}</Text> : null}
              </>
            ) : null}
          </>
        ) : payeeIsMe ? (
          <>
            <Text style={styles.mutedText}>Save your UPI ID so people can pay you from Kaesu.</Text>
            <TextInput
              accessibilityLabel="Your UPI ID"
              autoCapitalize="none"
              autoCorrect={false}
              editable={!savingUpi && !submitting}
              onChangeText={setMyUpiInput}
              placeholder="name@okbank"
              placeholderTextColor={colors.inkMuted}
              style={styles.input}
              value={myUpiInput}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Save my UPI ID"
              disabled={savingUpi || submitting}
              onPress={() => void handleSaveMyUpiId()}
              style={({ pressed }) => [
                styles.secondaryButton,
                pressed && styles.pressed,
                savingUpi && styles.busyButton,
              ]}
            >
              <Text style={styles.secondaryButtonText}>
                {savingUpi ? 'Saving…' : 'Save my UPI ID'}
              </Text>
            </Pressable>
            {upiMessage ? <Text style={styles.mutedText}>{upiMessage}</Text> : null}
          </>
        ) : (
          <Text style={styles.mutedText}>
            {nameOf(toId)} has not saved a UPI ID yet. Pay them any way you like, then record it
            below.
          </Text>
        )}
      </View>

      {errorMessage ? (
        <Text accessibilityRole="alert" style={styles.errorText}>
          {errorMessage}
        </Text>
      ) : null}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Record payment"
        disabled={submitting}
        onPress={() => void handleRecord()}
        style={({ pressed }) => [
          styles.primaryButton,
          pressed && styles.pressed,
          submitting && styles.busyButton,
        ]}
      >
        <Text style={styles.primaryButtonText}>{submitting ? 'Recording…' : 'Record payment'}</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Cancel and go back"
        disabled={submitting}
        hitSlop={8}
        onPress={() => goHome(router)}
        style={styles.linkButton}
      >
        <Text style={styles.linkText}>Cancel</Text>
      </Pressable>
    </ScrollView>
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
  mutedText: {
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
