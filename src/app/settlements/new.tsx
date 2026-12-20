import { useAuth } from '@clerk/expo';
import DateTimePicker from '@react-native-community/datetimepicker';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, fontSize, radius, spacing } from '@/constants/theme';
import { LoadingScreen } from '@/components/LoadingScreen';
import { KaesuBrand } from '@/components/KaesuBrand';
import * as SecureStore from 'expo-secure-store';

import {
  ApiClientError,
  createApiClient,
  newIdempotencyKey,
  resolveApiBaseUrl,
  type LedgerMember,
} from '@/lib/api';
import {
  formatDateLabel,
  formatPaise,
  paiseToRupeeText,
  parseAmountToPaise,
  toDateString,
} from '@/lib/format';
import { useLedgerData } from '@/lib/ledger-data';
import { draftStorageKey } from '@/lib/drafts';
import { goHome } from '@/lib/navigation';
import { prepareUpiPayment } from '@/lib/upi';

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
  const { getToken, isLoaded, isSignedIn, userId } = useAuth();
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
      <LoadingScreen
        title="Getting your account ready"
        description="Checking your sign-in before opening the settle-up flow."
        tip="A payment is recorded after you confirm its details."
      />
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
      key={`${userId}.${ledgerId}.${fromId}.${toId}`}
      currentUserId={userId ?? ''}
      ledgerId={ledgerId}
      fromId={fromId}
      toId={toId}
      amountPaise={amountPaise}
      getToken={getToken}
    />
  );
}

function SettlementForm({
  currentUserId,
  ledgerId,
  fromId,
  toId,
  amountPaise: initialAmountPaise,
  getToken,
}: {
  currentUserId: string;
  ledgerId: string;
  fromId: string;
  toId: string;
  amountPaise: number | null;
  getToken: () => Promise<string | null>;
}) {
  const router = useRouter();
  const ledgerData = useLedgerData();
  const insets = useSafeAreaInsets();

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
  const [touchedAmount, setTouchedAmount] = useState(false);
  const [draftSaved, setDraftSaved] = useState(false);
  const draftKey = draftStorageKey(currentUserId, 'settlement', ledgerId, fromId, toId);
  const draftReadyRef = useRef(false);
  const submitKeyRef = useRef<string | null>(null);

  const [payeeUpiId, setPayeeUpiId] = useState<string | null>(null);
  const [myUpiInput, setMyUpiInput] = useState('');
  const [savingUpi, setSavingUpi] = useState(false);
  const [checkingUpi, setCheckingUpi] = useState(false);
  const checkingUpiRef = useRef(false);
  const mountedRef = useRef(true);
  const [upiMessage, setUpiMessage] = useState<string | null>(null);

  const paramsValid = Boolean(ledgerId && fromId && toId && initialAmountPaise);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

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

  useEffect(() => {
    if (!paramsValid || !draftKey) {
      draftReadyRef.current = true;
      return;
    }
    if (loadState !== 'ready') {
      return;
    }
    let cancelled = false;
    void (async (): Promise<void> => {
      let raw: string | null = null;
      try {
        raw = await SecureStore.getItemAsync(draftKey);
      } catch {
        raw = null;
      }
      draftReadyRef.current = true;
      if (cancelled || !raw) {
        return;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw) as unknown;
      } catch {
        return;
      }
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        return;
      }
      const draft = parsed as Record<string, unknown>;
      if (typeof draft.amountText === 'string') setAmountText(draft.amountText);
      if (typeof draft.note === 'string') setNote(draft.note);
      if (typeof draft.utr === 'string') setUtr(draft.utr);
      if (typeof draft.paidOn === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(draft.paidOn)) {
        setPaidOn(new Date(`${draft.paidOn}T00:00:00`));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadState, paramsValid, draftKey]);

  useEffect(() => {
    if (!paramsValid || !draftKey || loadState !== 'ready' || !draftReadyRef.current) {
      return;
    }
    const timer = setTimeout(() => {
      const draft = { amountText, note, utr, paidOn: toDateString(paidOn) };
      void SecureStore.setItemAsync(draftKey, JSON.stringify(draft))
        .then(() => {
          setDraftSaved(true);
        })
        .catch(() => undefined);
    }, 1_000);
    return () => {
      clearTimeout(timer);
    };
  }, [paramsValid, loadState, draftKey, amountText, note, utr, paidOn]);

  const nameById = new Map(members.map((member) => [member.userId, member.name]));
  const nameOf = (userId: string): string => nameById.get(userId) ?? userId;
  const labelOf = (userId: string): string => (userId === currentUserId ? 'You' : nameOf(userId));

  const amountPaise = parseAmountToPaise(amountText);

  const handlePayWithUpi = async (): Promise<void> => {
    if (!payeeUpiId || checkingUpiRef.current || submitting || savingUpi) {
      return;
    }
    if (amountPaise === null || amountPaise <= 0) {
      setErrorMessage('Enter an amount greater than zero.');
      return;
    }
    setErrorMessage(null);
    checkingUpiRef.current = true;
    setCheckingUpi(true);
    try {
      const client = createApiClient({ baseUrl: apiBaseUrl, getToken });
      const result = await prepareUpiPayment(
        async () => (await client.getLedger(ledgerId)).members,
        toId,
        payeeUpiId,
        amountPaise,
        note,
      );
      if (!mountedRef.current) return;
      if (result.kind === 'changed') {
        setPayeeUpiId(result.upiId);
        setMyUpiInput(result.upiId ?? '');
        setErrorMessage('The recipient’s UPI ID changed. Check the current details before paying.');
        return;
      }
      await Linking.openURL(result.url).catch((error: unknown) => {
        console.error('Opening the UPI app failed', error);
        setErrorMessage(
          'No UPI app could open the payment. Pay another way, then record it below.',
        );
      });
    } catch (error) {
      console.error('Checking the UPI payment destination failed', error);
      setErrorMessage('Could not verify the recipient’s UPI ID. Try again before paying.');
    } finally {
      checkingUpiRef.current = false;
      setCheckingUpi(false);
    }
  };

  const handleSaveMyUpiId = async (): Promise<void> => {
    if (checkingUpiRef.current) return;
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
      ledgerData.forceRefresh();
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
    if (checkingUpiRef.current) return;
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
      const key = submitKeyRef.current ?? newIdempotencyKey();
      submitKeyRef.current = key;
      await client.createSettlement(
        ledgerId,
        {
          fromUserId: fromId,
          toUserId: toId,
          amountPaise,
          paidOn: toDateString(paidOn),
          note: note.trim(),
          ...(trimmedUtr ? { utr: trimmedUtr } : {}),
        },
        key,
      );
      if (draftKey) void SecureStore.deleteItemAsync(draftKey).catch(() => undefined);
      ledgerData.forceRefresh();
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
        <KaesuBrand textStyle={styles.title} />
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
      <LoadingScreen
        title="Checking the ledger"
        variant="skeleton"
        description="Loading balances and members before you record a repayment."
        tip="A payment is recorded after you confirm its amount and date."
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
        <KaesuBrand textStyle={styles.title} />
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
      contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing.xl }]}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.header}>
        <KaesuBrand textStyle={styles.title} />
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
          editable={!submitting && !checkingUpi}
          keyboardType="decimal-pad"
          onBlur={() => setTouchedAmount(true)}
          onChangeText={setAmountText}
          placeholder="0"
          placeholderTextColor={colors.inkMuted}
          style={styles.amountInput}
          value={amountText}
        />
        {touchedAmount && (amountPaise === null || amountPaise <= 0) ? (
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
          disabled={submitting || checkingUpi}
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
          editable={!submitting && !checkingUpi}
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
          editable={!submitting && !checkingUpi}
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
              disabled={submitting || savingUpi || checkingUpi}
              onPress={() => void handlePayWithUpi()}
              style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
            >
              <Text style={styles.secondaryButtonText}>
                {checkingUpi ? 'Checking recipient…' : 'Pay with UPI app'}
              </Text>
            </Pressable>
            {payeeIsMe ? (
              <>
                <Text style={styles.mutedText}>Change your UPI ID if this one is wrong.</Text>
                <TextInput
                  accessibilityLabel="Your UPI ID"
                  autoCapitalize="none"
                  autoCorrect={false}
                  editable={!savingUpi && !submitting && !checkingUpi}
                  onChangeText={setMyUpiInput}
                  placeholder="name@okbank"
                  placeholderTextColor={colors.inkMuted}
                  style={styles.input}
                  value={myUpiInput}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Save my UPI ID"
                  disabled={savingUpi || submitting || checkingUpi}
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
              editable={!savingUpi && !submitting && !checkingUpi}
              onChangeText={setMyUpiInput}
              placeholder="name@okbank"
              placeholderTextColor={colors.inkMuted}
              style={styles.input}
              value={myUpiInput}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Save my UPI ID"
              disabled={savingUpi || submitting || checkingUpi}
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
      {draftSaved && paramsValid ? (
        <Text style={styles.mutedText}>Draft saved on this device</Text>
      ) : null}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Record payment"
        disabled={submitting || checkingUpi}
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
        disabled={submitting || checkingUpi}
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
