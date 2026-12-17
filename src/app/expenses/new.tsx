import { useAuth, useUser } from '@clerk/expo';
import DateTimePicker from '@react-native-community/datetimepicker';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { ConfirmDialog } from '@/components/ConfirmDialog';
import { colors, fontSize, radius, spacing } from '@/constants/theme';
import { ApiClientError, createApiClient, resolveApiBaseUrl, type LedgerMember } from '@/lib/api';
import { EXPENSE_CATEGORY_KEYS, labelOfCategory, type ExpenseCategoryKey } from '@/lib/categories';
import {
  formatDateLabel,
  formatPaise,
  paiseToRupeeText,
  parseAmountToPaise,
  toDateString,
} from '@/lib/format';
import { splitExpenseShares } from '@/lib/ledger';
import { goHome } from '@/lib/navigation';

const apiBaseUrl = resolveApiBaseUrl(process.env.EXPO_PUBLIC_API_URL, Platform.OS);

function parseLocalDate(dateString: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateString);
  if (!match) {
    return new Date();
  }
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function singleParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? '';
}

export default function NewExpense() {
  const { getToken, isLoaded, isSignedIn } = useAuth();
  const params = useLocalSearchParams<{
    ledgerId?: string | string[];
    expenseId?: string | string[];
    paidBy?: string | string[];
    participants?: string | string[];
    category?: string | string[];
    note?: string | string[];
  }>();
  const ledgerId = singleParam(params.ledgerId);
  const expenseId = singleParam(params.expenseId);
  // Prefill from a due-today recurring bill (D-004): payer, sharers,
  // category, and note come from the template; the amount stays empty.
  const prefillPaidBy = singleParam(params.paidBy);
  const prefillParticipants = singleParam(params.participants);
  const prefillCategory = singleParam(params.category);
  const prefillNote = singleParam(params.note);

  if (!isLoaded) {
    return (
      <View style={[styles.screen, styles.centered]}>
        <ActivityIndicator accessibilityLabel="Loading Kaesu" color={colors.accent} />
        <Text style={styles.mutedText}>Loading Kaesu…</Text>
      </View>
    );
  }

  if (!isSignedIn) {
    const redirect = expenseId
      ? `/expenses/new?ledgerId=${ledgerId}&expenseId=${expenseId}`
      : `/expenses/new?ledgerId=${ledgerId}`;
    return (
      <Redirect
        href={{
          pathname: '/sign-in',
          params: { redirect },
        }}
      />
    );
  }

  return (
    <ExpenseForm
      ledgerId={ledgerId}
      expenseId={expenseId}
      getToken={getToken}
      prefillPaidBy={prefillPaidBy}
      prefillParticipants={prefillParticipants}
      prefillCategory={prefillCategory}
      prefillNote={prefillNote}
    />
  );
}

function ExpenseForm({
  ledgerId,
  expenseId,
  getToken,
  prefillPaidBy,
  prefillParticipants,
  prefillCategory,
  prefillNote,
}: {
  ledgerId: string;
  expenseId: string;
  getToken: () => Promise<string | null>;
  prefillPaidBy: string;
  prefillParticipants: string;
  prefillCategory: string;
  prefillNote: string;
}) {
  const router = useRouter();
  const { user } = useUser();
  const currentUserId = user?.id ?? '';

  const [ledgerName, setLedgerName] = useState('');
  const [members, setMembers] = useState<LedgerMember[]>([]);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const [amountText, setAmountText] = useState('');
  const [paidById, setPaidById] = useState('');
  const [participantIds, setParticipantIds] = useState<string[]>([]);
  const [splitMode, setSplitMode] = useState<'equal' | 'exact'>('equal');
  const [shareTexts, setShareTexts] = useState<Record<string, string>>({});
  const [category, setCategory] = useState<ExpenseCategoryKey>('other');
  const [happenedOn, setHappenedOn] = useState<Date>(() => new Date());
  const [maximumDate] = useState<Date>(() => new Date());
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [note, setNote] = useState('');
  const [makeRecurring, setMakeRecurring] = useState(false);
  const [dueDayText, setDueDayText] = useState('1');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async (): Promise<void> => {
      if (!ledgerId) {
        return;
      }
      const client = createApiClient({ baseUrl: apiBaseUrl, getToken });
      const detail = await client.getLedger(ledgerId);
      const active = detail.members.filter((member) => member.status === 'active');
      const existing = expenseId
        ? (await client.getExpenses(ledgerId)).find((expense) => expense.id === expenseId)
        : undefined;
      if (cancelled) {
        return;
      }
      if (expenseId && !existing) {
        setLoadState('error');
        setLoadError('That expense could not be found. It may have been deleted.');
        return;
      }
      // Former members already on this expense stay listed so they can stay on it.
      const involvedIds = existing ? [existing.paidById, ...existing.participantIds] : [];
      const visible = detail.members.filter(
        (member) => member.status === 'active' || involvedIds.includes(member.userId),
      );
      setLedgerName(detail.ledger.name);
      setMembers(visible);
      if (existing) {
        setAmountText(paiseToRupeeText(existing.amountPaise));
        setPaidById(existing.paidById);
        setParticipantIds(existing.participantIds);
        setSplitMode('exact');
        setShareTexts(
          existing.participants.reduce<Record<string, string>>((next, participant) => {
            next[participant.userId] = paiseToRupeeText(participant.sharePaise);
            return next;
          }, {}),
        );
        setCategory(
          (EXPENSE_CATEGORY_KEYS as readonly string[]).includes(existing.category)
            ? (existing.category as ExpenseCategoryKey)
            : 'other',
        );
        setHappenedOn(parseLocalDate(existing.happenedOn));
        setNote(existing.note);
      } else {
        const prefillIds = prefillParticipants
          .split(',')
          .filter((id) => active.some((member) => member.userId === id));
        setPaidById((previous) => {
          if (previous && active.some((member) => member.userId === previous)) {
            return previous;
          }
          if (prefillPaidBy && active.some((member) => member.userId === prefillPaidBy)) {
            return prefillPaidBy;
          }
          const mine = active.find((member) => member.userId === currentUserId);
          return mine?.userId ?? active[0]?.userId ?? '';
        });
        setParticipantIds((previous) =>
          previous.length > 0
            ? previous.filter((id) => active.some((member) => member.userId === id))
            : prefillIds.length > 0
              ? prefillIds
              : active.map((member) => member.userId),
        );
        if ((EXPENSE_CATEGORY_KEYS as readonly string[]).includes(prefillCategory)) {
          setCategory(prefillCategory as ExpenseCategoryKey);
        }
        if (prefillNote) {
          setNote(prefillNote);
        }
      }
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
  }, [
    getToken,
    ledgerId,
    expenseId,
    attempt,
    currentUserId,
    prefillPaidBy,
    prefillParticipants,
    prefillCategory,
    prefillNote,
  ]);

  const toggleParticipant = (userId: string): void => {
    setParticipantIds((previous) =>
      previous.includes(userId) ? previous.filter((id) => id !== userId) : [...previous, userId],
    );
    setShareTexts((previous) => {
      if (!(userId in previous)) {
        return previous;
      }
      const next = { ...previous };
      delete next[userId];
      return next;
    });
  };

  const handleEqualizeShares = (): void => {
    const totalPaise = parseAmountToPaise(amountText);
    if (totalPaise === null || totalPaise <= 0 || participantIds.length === 0) {
      return;
    }
    const shares = splitExpenseShares(totalPaise, participantIds);
    setShareTexts(
      participantIds.reduce<Record<string, string>>((next, userId) => {
        next[userId] = paiseToRupeeText(shares.get(userId) ?? 0);
        return next;
      }, {}),
    );
  };

  const handleSubmit = async (): Promise<void> => {
    const amountPaise = parseAmountToPaise(amountText);
    if (amountPaise === null || amountPaise <= 0) {
      setErrorMessage('Enter an amount greater than zero.');
      return;
    }
    if (!paidById) {
      setErrorMessage('Pick who paid.');
      return;
    }
    if (participantIds.length === 0) {
      setErrorMessage('Pick at least one person who shares this expense.');
      return;
    }
    let exactParticipants: Array<{ userId: string; sharePaise: number }> | undefined;
    if (splitMode === 'exact') {
      const shares: Array<{ userId: string; sharePaise: number }> = [];
      for (const userId of participantIds) {
        const sharePaise = parseAmountToPaise(shareTexts[userId] ?? '');
        if (sharePaise === null || sharePaise <= 0) {
          const member = members.find((candidate) => candidate.userId === userId);
          setErrorMessage(`${member?.name ?? 'A participant'} needs a share above zero.`);
          return;
        }
        shares.push({ userId, sharePaise });
      }
      const assignedPaise = shares.reduce((sum, share) => sum + share.sharePaise, 0);
      if (assignedPaise < amountPaise) {
        setErrorMessage(`${formatPaise(amountPaise - assignedPaise)} still to assign.`);
        return;
      }
      if (assignedPaise > amountPaise) {
        setErrorMessage(
          `Shares are ${formatPaise(assignedPaise - amountPaise)} over the bill total.`,
        );
        return;
      }
      exactParticipants = shares;
    }
    let recurring: { dueDay: number } | undefined;
    if (!expenseId && makeRecurring) {
      const dueDay = Number(dueDayText.trim());
      if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 28) {
        setErrorMessage('The due day must be a whole number from 1 to 28.');
        return;
      }
      recurring = { dueDay };
    }
    setErrorMessage(null);
    setSubmitting(true);
    try {
      const client = createApiClient({ baseUrl: apiBaseUrl, getToken });
      const input = {
        paidById,
        ...(exactParticipants ? { participants: exactParticipants } : { participantIds }),
        amountPaise,
        category,
        note: note.trim(),
        happenedOn: toDateString(happenedOn),
        ...(recurring ? { recurring } : {}),
      };
      if (expenseId) {
        await client.updateExpense(ledgerId, expenseId, input);
      } else {
        await client.createExpense(ledgerId, input);
      }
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
    if (!expenseId) {
      return;
    }
    setErrorMessage(null);
    setDeleting(true);
    try {
      const client = createApiClient({ baseUrl: apiBaseUrl, getToken });
      await client.deleteExpense(ledgerId, expenseId);
      setConfirmDeleteOpen(false);
      goHome(router);
    } catch (error) {
      if (error instanceof ApiClientError && error.status === 401) {
        setErrorMessage('Your session has expired. Sign out and sign in again.');
      } else if (error instanceof ApiClientError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage('Something went wrong while deleting. Try again.');
      }
      setConfirmDeleteOpen(false);
      setDeleting(false);
    }
  };

  if (!ledgerId) {
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <Text style={styles.title}>Kaesu</Text>
        <View style={styles.card}>
          <Text style={styles.bodyText}>Missing ledger. Go back and open the ledger again.</Text>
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

  if (members.length === 0) {
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <Text style={styles.title}>Kaesu</Text>
        <View style={styles.card}>
          <Text style={styles.bodyText}>
            No active members can share expenses in this ledger yet. Open the ledger from home to
            see its balances.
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

  const amountPaise = parseAmountToPaise(amountText);
  const assignedPaise = participantIds.reduce(
    (sum, userId) => sum + (parseAmountToPaise(shareTexts[userId] ?? '') ?? 0),
    0,
  );
  const remainingPaise =
    amountPaise !== null && amountPaise > 0 ? amountPaise - assignedPaise : null;
  const nameSuffix = (member: LedgerMember): string =>
    member.userId === currentUserId ? ' (You)' : member.status === 'former' ? ' (former)' : '';

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.header}>
        <Text style={styles.title}>Kaesu</Text>
        <Text style={styles.subtitle}>
          {expenseId ? `Edit expense in ${ledgerName}` : `Add an expense to ${ledgerName}`}
        </Text>
      </View>

      <View style={styles.section}>
        <Text style={styles.fieldLabel}>Amount</Text>
        <TextInput
          accessibilityLabel="Amount in rupees"
          editable={!submitting}
          keyboardType="decimal-pad"
          onChangeText={setAmountText}
          placeholder="0"
          placeholderTextColor={colors.inkMuted}
          style={styles.amountInput}
          value={amountText}
        />
        {amountPaise !== null && amountPaise > 0 ? (
          <Text style={styles.mutedText}>{formatPaise(amountPaise)} total</Text>
        ) : null}
      </View>

      <View style={styles.section}>
        <Text style={styles.heading}>Who paid</Text>
        {members.map((member) => (
          <MemberRow
            key={`payer-${member.userId}`}
            label={`${member.name}${nameSuffix(member)}`}
            selected={paidById === member.userId}
            selectionKind="radio"
            disabled={submitting}
            onPress={() => setPaidById(member.userId)}
          />
        ))}
      </View>

      <View style={styles.section}>
        <Text style={styles.heading}>Who shares it</Text>
        <View style={styles.modeRow}>
          <Pressable
            accessibilityRole="radio"
            accessibilityLabel="Split equally"
            accessibilityState={{ selected: splitMode === 'equal' }}
            disabled={submitting}
            onPress={() => setSplitMode('equal')}
            style={[styles.categoryChip, splitMode === 'equal' && styles.categoryChipSelected]}
          >
            <Text
              style={[
                styles.categoryChipText,
                splitMode === 'equal' && styles.categoryChipTextSelected,
              ]}
            >
              Equal
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="radio"
            accessibilityLabel="Exact amounts per person"
            accessibilityState={{ selected: splitMode === 'exact' }}
            disabled={submitting}
            onPress={() => setSplitMode('exact')}
            style={[styles.categoryChip, splitMode === 'exact' && styles.categoryChipSelected]}
          >
            <Text
              style={[
                styles.categoryChipText,
                splitMode === 'exact' && styles.categoryChipTextSelected,
              ]}
            >
              Exact amounts
            </Text>
          </Pressable>
        </View>
        {members.map((member) => {
          const isSelected = participantIds.includes(member.userId);
          if (splitMode === 'exact' && isSelected) {
            return (
              <View key={`share-${member.userId}`} style={styles.shareRow}>
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityLabel={`${member.name}${nameSuffix(member)}, remove from expense`}
                  accessibilityState={{ checked: isSelected, selected: isSelected }}
                  disabled={submitting}
                  onPress={() => toggleParticipant(member.userId)}
                  style={({ pressed }) => [styles.shareToggle, pressed && styles.pressed]}
                >
                  <View style={[styles.selectionBox, styles.selectionBoxSelected]}>
                    <Text style={styles.selectionMark}>✓</Text>
                  </View>
                  <Text style={styles.bodyText}>{`${member.name}${nameSuffix(member)}`}</Text>
                </Pressable>
                <TextInput
                  accessibilityLabel={`${member.name} share in rupees`}
                  editable={!submitting}
                  keyboardType="decimal-pad"
                  onChangeText={(text) =>
                    setShareTexts((previous) => ({ ...previous, [member.userId]: text }))
                  }
                  placeholder="0"
                  placeholderTextColor={colors.inkMuted}
                  style={styles.shareInput}
                  value={shareTexts[member.userId] ?? ''}
                />
              </View>
            );
          }
          return (
            <MemberRow
              key={`share-${member.userId}`}
              label={`${member.name}${nameSuffix(member)}`}
              selected={isSelected}
              selectionKind="checkbox"
              disabled={submitting}
              onPress={() => toggleParticipant(member.userId)}
            />
          );
        })}
        {splitMode === 'equal' ? (
          <Text style={styles.mutedText}>
            {participantIds.length} of {members.length} sharing · split equally
          </Text>
        ) : (
          <>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Fill shares equally"
              hitSlop={8}
              disabled={submitting}
              onPress={handleEqualizeShares}
              style={({ pressed }) => [styles.equalizeButton, pressed && styles.pressed]}
            >
              <Text style={styles.linkText}>Fill shares equally</Text>
            </Pressable>
            {remainingPaise !== null ? (
              <Text
                style={[
                  styles.mutedText,
                  remainingPaise === 0 && styles.shareOkText,
                  remainingPaise < 0 && styles.shareOverText,
                ]}
              >
                {remainingPaise > 0
                  ? `${formatPaise(remainingPaise)} still to assign`
                  : remainingPaise < 0
                    ? `${formatPaise(-remainingPaise)} over the bill total`
                    : 'Shares add up to the bill total'}
              </Text>
            ) : null}
          </>
        )}
      </View>

      <View style={styles.section}>
        <Text style={styles.heading}>Category</Text>
        <View style={styles.chipRow}>
          {EXPENSE_CATEGORY_KEYS.map((key) => {
            const isSelected = category === key;
            return (
              <Pressable
                key={key}
                accessibilityRole="radio"
                accessibilityLabel={labelOfCategory(key)}
                accessibilityState={{ selected: isSelected }}
                disabled={submitting}
                onPress={() => setCategory(key)}
                style={[styles.categoryChip, isSelected && styles.categoryChipSelected]}
              >
                <Text
                  style={[styles.categoryChipText, isSelected && styles.categoryChipTextSelected]}
                >
                  {labelOfCategory(key)}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={styles.section}>
        <Text style={styles.heading}>When it happened</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Change the expense date"
          disabled={submitting}
          onPress={() => setShowDatePicker(true)}
          style={({ pressed }) => [styles.dateButton, pressed && styles.pressed]}
        >
          <Text style={styles.bodyText}>{formatDateLabel(toDateString(happenedOn))}</Text>
          <Text style={styles.linkText}>Change</Text>
        </Pressable>
        {showDatePicker ? (
          <DateTimePicker
            mode="date"
            value={happenedOn}
            maximumDate={maximumDate}
            onChange={(_event, date) => {
              setShowDatePicker(false);
              if (date) {
                setHappenedOn(date);
              }
            }}
          />
        ) : null}
      </View>

      <View style={styles.section}>
        <Text style={styles.fieldLabel}>Note (optional)</Text>
        <TextInput
          accessibilityLabel="Expense note"
          editable={!submitting}
          maxLength={280}
          onChangeText={setNote}
          placeholder="What was it for?"
          placeholderTextColor={colors.inkMuted}
          style={styles.input}
          value={note}
        />
      </View>

      {!expenseId ? (
        <View style={styles.section}>
          <Text style={styles.heading}>Repeats monthly?</Text>
          <Pressable
            accessibilityRole="checkbox"
            accessibilityLabel="Make this a monthly recurring bill"
            accessibilityState={{ checked: makeRecurring, disabled: submitting }}
            disabled={submitting}
            onPress={() => setMakeRecurring((value) => !value)}
            style={({ pressed }) => [
              styles.memberRow,
              pressed && styles.pressed,
              submitting && styles.busyButton,
            ]}
          >
            <View style={[styles.selectionBox, makeRecurring && styles.selectionBoxSelected]}>
              {makeRecurring ? <Text style={styles.selectionMark}>✓</Text> : null}
            </View>
            <Text style={styles.bodyText}>Make this a monthly recurring bill</Text>
          </Pressable>
          {makeRecurring ? (
            <>
              <Text style={styles.fieldLabel}>Due day of the month</Text>
              <TextInput
                accessibilityLabel="Due day, 1 to 28"
                editable={!submitting}
                keyboardType="number-pad"
                maxLength={2}
                onChangeText={setDueDayText}
                placeholder="1"
                placeholderTextColor={colors.inkMuted}
                style={styles.input}
                value={dueDayText}
              />
              <Text style={styles.mutedText}>
                1 to 28. It logs itself on this day each month. This month&apos;s bill is the
                expense saved now.
              </Text>
            </>
          ) : null}
        </View>
      ) : null}

      {errorMessage ? (
        <Text accessibilityRole="alert" style={styles.errorText}>
          {errorMessage}
        </Text>
      ) : null}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={expenseId ? 'Save changes' : 'Save expense'}
        disabled={submitting || deleting}
        onPress={() => void handleSubmit()}
        style={({ pressed }) => [
          styles.primaryButton,
          pressed && styles.pressed,
          submitting && styles.busyButton,
        ]}
      >
        <Text style={styles.primaryButtonText}>
          {submitting ? 'Saving…' : expenseId ? 'Save changes' : 'Save expense'}
        </Text>
      </Pressable>

      {expenseId ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Delete expense"
          disabled={submitting || deleting}
          onPress={() => setConfirmDeleteOpen(true)}
          style={({ pressed }) => [
            styles.deleteButton,
            pressed && styles.pressed,
            deleting && styles.busyButton,
          ]}
        >
          <Text style={styles.deleteButtonText}>{deleting ? 'Deleting…' : 'Delete expense'}</Text>
        </Pressable>
      ) : null}

      <ConfirmDialog
        cancelLabel="Cancel"
        confirmLabel="Delete"
        destructive
        message="It leaves balances right away. The activity feed keeps a full copy of what was removed."
        onCancel={() => setConfirmDeleteOpen(false)}
        onConfirm={() => void handleDelete()}
        title="Delete this expense?"
        visible={confirmDeleteOpen}
        confirmBusy={deleting}
        busyLabel="Deleting…"
      />
    </ScrollView>
  );
}

function MemberRow({
  label,
  selected,
  selectionKind,
  disabled = false,
  onPress,
}: {
  label: string;
  selected: boolean;
  selectionKind: 'radio' | 'checkbox';
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole={selectionKind === 'radio' ? 'radio' : 'checkbox'}
      accessibilityLabel={label}
      accessibilityState={{ checked: selected, disabled, selected }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.memberRow,
        pressed && styles.pressed,
        disabled && styles.busyButton,
      ]}
    >
      <View
        style={[
          styles.selectionBox,
          selectionKind === 'radio' && styles.radioBox,
          selected && styles.selectionBoxSelected,
        ]}
      >
        {selected ? (
          <Text style={styles.selectionMark}>{selectionKind === 'radio' ? '●' : '✓'}</Text>
        ) : null}
      </View>
      <Text style={styles.bodyText}>{label}</Text>
    </Pressable>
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
  memberRow: {
    alignItems: 'center',
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderRadius: radius.card,
    borderWidth: 1,
    flexDirection: 'row',
    gap: spacing.md,
    minHeight: 48,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  modeRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  shareRow: {
    alignItems: 'center',
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderRadius: radius.card,
    borderWidth: 1,
    flexDirection: 'row',
    gap: spacing.sm,
    minHeight: 56,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  shareToggle: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    gap: spacing.md,
    minHeight: 44,
  },
  shareInput: {
    backgroundColor: colors.background,
    borderColor: colors.border,
    borderRadius: radius.chip,
    borderWidth: 1,
    color: colors.ink,
    fontSize: fontSize.body,
    fontVariant: ['tabular-nums'],
    minHeight: 44,
    paddingHorizontal: spacing.sm,
    textAlign: 'right',
    width: 118,
  },
  equalizeButton: {
    justifyContent: 'center',
    minHeight: 44,
  },
  shareOkText: {
    color: colors.owedToYou,
    fontWeight: '600',
  },
  shareOverText: {
    color: colors.youOwe,
    fontWeight: '600',
  },
  selectionBox: {
    alignItems: 'center',
    borderColor: colors.accent,
    borderRadius: radius.chip,
    borderWidth: 2,
    height: 24,
    justifyContent: 'center',
    width: 24,
  },
  radioBox: {
    borderRadius: radius.pill,
  },
  selectionBoxSelected: {
    backgroundColor: colors.accent,
  },
  selectionMark: {
    color: colors.card,
    fontSize: fontSize.caption,
    fontWeight: '700',
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  categoryChip: {
    alignItems: 'center',
    backgroundColor: colors.butter,
    borderRadius: radius.pill,
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  categoryChipSelected: {
    backgroundColor: colors.accent,
  },
  categoryChipText: {
    color: colors.ink,
    fontSize: fontSize.body,
    fontWeight: '600',
  },
  categoryChipTextSelected: {
    color: colors.card,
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
  deleteButton: {
    alignItems: 'center',
    backgroundColor: colors.danger,
    borderRadius: radius.card,
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: spacing.md,
  },
  deleteButtonText: {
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
