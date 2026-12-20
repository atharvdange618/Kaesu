import { useAuth, useUser } from '@clerk/expo';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { colors, fontSize, radius, spacing } from '@/constants/theme';
import { LoadingScreen } from '@/components/LoadingScreen';
import { KaesuBrand } from '@/components/KaesuBrand';
import {
  createApiClient,
  newIdempotencyKey,
  resolveApiBaseUrl,
  type LedgerMember,
  type RecurringTemplate,
} from '@/lib/api';
import { EXPENSE_CATEGORY_KEYS, labelOfCategory, type ExpenseCategoryKey } from '@/lib/categories';
import { formatPaise, parseAmountToPaise, paiseToRupeeText } from '@/lib/format';
import { splitExpenseShares } from '@/lib/ledger';
import { ledgerErrorMessage, useLedgerData } from '@/lib/ledger-data';
import { goHome } from '@/lib/navigation';
import { setTemplatePaused } from '@/lib/recurring-state';

const apiBaseUrl = resolveApiBaseUrl(process.env.EXPO_PUBLIC_API_URL, Platform.OS);

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? '';
}

export default function RecurringScreenRoute() {
  const { getToken, isLoaded, isSignedIn } = useAuth();
  const params = useLocalSearchParams<{ ledgerId?: string | string[] }>();
  const ledgerId = firstParam(params.ledgerId);

  if (!isLoaded) {
    return (
      <LoadingScreen
        title="Getting your account ready"
        description="Checking your sign-in before opening your recurring bills."
        tip="Fixed bills auto-log; variable bills remind the usual payer."
      />
    );
  }

  if (!isSignedIn) {
    return (
      <Redirect
        href={{
          pathname: '/sign-in',
          params: { redirect: `/recurring?ledgerId=${ledgerId}` },
        }}
      />
    );
  }

  return <RecurringScreen ledgerId={ledgerId} getToken={getToken} />;
}

interface TemplateFormState {
  mode: 'fixed' | 'variable';
  dueDayText: string;
  amountText: string;
  splitMode: 'equal' | 'exact';
  paidById: string;
  participantIds: string[];
  shareTexts: Record<string, string>;
  category: ExpenseCategoryKey;
  note: string;
}

function blankForm(): TemplateFormState {
  return {
    mode: 'fixed',
    dueDayText: '1',
    amountText: '',
    splitMode: 'equal',
    paidById: '',
    participantIds: [],
    shareTexts: {},
    category: 'other',
    note: '',
  };
}

function formFromTemplate(template: RecurringTemplate): TemplateFormState {
  return {
    mode: template.mode,
    dueDayText: String(template.dueDay),
    amountText: template.amountPaise === null ? '' : paiseToRupeeText(template.amountPaise),
    splitMode: template.splitMode,
    paidById: template.paidById,
    participantIds: [...template.participantIds],
    shareTexts: template.participants.reduce<Record<string, string>>((next, participant) => {
      if (participant.sharePaise !== null) {
        next[participant.userId] = paiseToRupeeText(participant.sharePaise);
      }
      return next;
    }, {}),
    category: (EXPENSE_CATEGORY_KEYS as readonly string[]).includes(template.category)
      ? (template.category as ExpenseCategoryKey)
      : 'other',
    note: template.note,
  };
}

function RecurringScreen({
  ledgerId,
  getToken,
}: {
  ledgerId: string;
  getToken: () => Promise<string | null>;
}) {
  const router = useRouter();
  const { user } = useUser();
  const data = useLedgerData();
  const currentUserId = user?.id ?? '';

  const seededTemplates =
    data.state.kind === 'ready' && data.state.data.ledger.id === ledgerId
      ? data.state.data.templates
      : null;

  const [templates, setTemplates] = useState<RecurringTemplate[]>(() => seededTemplates ?? []);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>(() =>
    seededTemplates ? 'ready' : 'loading',
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(() => new Set());
  const pendingToggles = useRef(new Set<string>());

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<TemplateFormState>(blankForm());
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [touchedDueDay, setTouchedDueDay] = useState(false);
  const [touchedAmount, setTouchedAmount] = useState(false);
  const submitKeyRef = useRef<string | null>(null);

  const members: LedgerMember[] = data.state.kind === 'ready' ? data.state.data.members : [];
  const activeMembers = members.filter((member) => member.status === 'active');
  const myStatus = members.find((member) => member.userId === currentUserId)?.status;
  const ledgerName =
    data.state.kind === 'ready'
      ? (data.state.data.ledgers.find((ledger) => ledger.id === ledgerId)?.name ?? null)
      : null;

  const seededSnapshotRef = useRef<RecurringTemplate[] | null>(seededTemplates);

  useEffect(() => {
    if (!ledgerId || seededSnapshotRef.current) {
      return;
    }
    let cancelled = false;
    async function load(): Promise<void> {
      try {
        const client = createApiClient({ baseUrl: apiBaseUrl, getToken });
        const list = await client.listTemplates(ledgerId);
        if (cancelled) {
          return;
        }
        setTemplates(list);
        setLoadState('ready');
      } catch (error) {
        if (cancelled) {
          return;
        }
        setLoadError(ledgerErrorMessage(error));
        setLoadState('error');
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [ledgerId, attempt, getToken]);

  const handleBack = (): void => {
    if (router.canGoBack()) {
      router.back();
    } else {
      goHome(router);
    }
  };

  const reload = async (): Promise<void> => {
    const client = createApiClient({ baseUrl: apiBaseUrl, getToken });
    const list = await client.listTemplates(ledgerId);
    setTemplates(list);
    // Home reads templates from the shared load cycle (due-today row).
    data.forceRefresh();
  };

  const openCreateForm = (): void => {
    submitKeyRef.current = newIdempotencyKey();
    setTouchedDueDay(false);
    setTouchedAmount(false);
    const next = blankForm();
    next.paidById =
      activeMembers.find((member) => member.userId === currentUserId)?.userId ??
      activeMembers[0]?.userId ??
      '';
    next.participantIds = activeMembers.map((member) => member.userId);
    setForm(next);
    setEditingId(null);
    setFormError(null);
    setFormOpen(true);
  };

  const openEditForm = (template: RecurringTemplate): void => {
    setTouchedDueDay(false);
    setTouchedAmount(false);
    setForm(formFromTemplate(template));
    setEditingId(template.id);
    setFormError(null);
    setFormOpen(true);
  };

  const handleSave = async (): Promise<void> => {
    const dueDay = Number(form.dueDayText.trim());
    if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 28) {
      setFormError('The due day must be a whole number from 1 to 28.');
      return;
    }
    if (!form.paidById) {
      setFormError('Pick who usually pays.');
      return;
    }
    if (form.participantIds.length === 0) {
      setFormError('Pick at least one person who shares this bill.');
      return;
    }

    const mode = form.mode;
    const splitMode = mode === 'variable' ? 'equal' : form.splitMode;
    let amountPaise: number | undefined;
    let exactParticipants: Array<{ userId: string; sharePaise: number }> | undefined;

    if (mode === 'fixed') {
      const parsed = parseAmountToPaise(form.amountText);
      if (parsed === null || parsed <= 0) {
        setFormError('Enter an amount greater than zero.');
        return;
      }
      amountPaise = parsed;
      if (splitMode === 'exact') {
        const shares: Array<{ userId: string; sharePaise: number }> = [];
        for (const userId of form.participantIds) {
          const sharePaise = parseAmountToPaise(form.shareTexts[userId] ?? '');
          if (sharePaise === null || sharePaise <= 0) {
            const member = members.find((candidate) => candidate.userId === userId);
            setFormError(`${member?.name ?? 'A participant'} needs a share above zero.`);
            return;
          }
          shares.push({ userId, sharePaise });
        }
        const assignedPaise = shares.reduce((sum, share) => sum + share.sharePaise, 0);
        if (assignedPaise !== amountPaise) {
          setFormError(
            assignedPaise < amountPaise
              ? `${formatPaise(amountPaise - assignedPaise)} still to assign.`
              : `Shares are ${formatPaise(assignedPaise - amountPaise)} over the bill total.`,
          );
          return;
        }
        exactParticipants = shares;
      }
    }

    setFormError(null);
    setSaving(true);
    try {
      const client = createApiClient({ baseUrl: apiBaseUrl, getToken });
      const input = {
        mode,
        dueDay,
        ...(amountPaise === undefined ? {} : { amountPaise }),
        splitMode,
        paidById: form.paidById,
        category: form.category,
        note: form.note.trim(),
        ...(exactParticipants
          ? { participants: exactParticipants }
          : { participantIds: form.participantIds }),
      };
      if (editingId) {
        await client.updateTemplate(ledgerId, editingId, input);
      } else {
        const key = submitKeyRef.current ?? newIdempotencyKey();
        submitKeyRef.current = key;
        await client.createTemplate(ledgerId, input, key);
      }
      await reload();
      setFormOpen(false);
      setEditingId(null);
    } catch (error) {
      setFormError(ledgerErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const handlePauseToggle = async (template: RecurringTemplate): Promise<void> => {
    if (pendingToggles.current.has(template.id)) return;
    pendingToggles.current.add(template.id);
    setBusyIds(new Set(pendingToggles.current));
    setActionError(null);
    setTemplates((current) => setTemplatePaused(current, template.id, !template.paused));
    try {
      const client = createApiClient({ baseUrl: apiBaseUrl, getToken });
      if (template.paused) {
        await client.resumeTemplate(ledgerId, template.id);
      } else {
        await client.pauseTemplate(ledgerId, template.id);
      }
      data.forceRefresh();
    } catch (error) {
      console.error('Pausing template failed', error);
      setTemplates((current) => setTemplatePaused(current, template.id, template.paused));
      setActionError(ledgerErrorMessage(error));
    } finally {
      pendingToggles.current.delete(template.id);
      setBusyIds(new Set(pendingToggles.current));
    }
  };

  const toggleParticipant = (userId: string): void => {
    setForm((previous) => ({
      ...previous,
      participantIds: previous.participantIds.includes(userId)
        ? previous.participantIds.filter((id) => id !== userId)
        : [...previous.participantIds, userId],
      shareTexts: (() => {
        if (!(userId in previous.shareTexts)) {
          return previous.shareTexts;
        }
        const next = { ...previous.shareTexts };
        delete next[userId];
        return next;
      })(),
    }));
  };

  const handleEqualizeShares = (): void => {
    const amountPaise = form.mode === 'fixed' ? parseAmountToPaise(form.amountText) : null;
    if (amountPaise === null || amountPaise <= 0 || form.participantIds.length === 0) {
      return;
    }
    const shares = splitExpenseShares(amountPaise, form.participantIds);
    setForm((previous) => ({
      ...previous,
      shareTexts: previous.participantIds.reduce<Record<string, string>>((next, userId) => {
        next[userId] = paiseToRupeeText(shares.get(userId) ?? 0);
        return next;
      }, {}),
    }));
  };

  if (!ledgerId) {
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <KaesuBrand textStyle={styles.title} />
        <View style={styles.card}>
          <Text style={styles.cardText}>
            Missing ledger. Open recurring bills from the ledger drawer on the home screen.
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

  if (loadState === 'loading' || data.state.kind === 'loading') {
    return (
      <LoadingScreen
        title="Finding your recurring bills"
        variant="skeleton"
        description="Checking due dates, reminders, and saved templates."
        tip="Fixed bills auto-log; variable bills remind the usual payer."
      />
    );
  }

  if (loadState === 'error') {
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <KaesuBrand textStyle={styles.title} />
        <View style={styles.card}>
          <Text style={styles.cardText}>{loadError}</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Retry loading recurring bills"
          onPress={() => {
            const snapshot = seededSnapshotRef.current;
            if (snapshot) {
              setTemplates(snapshot);
              setLoadState('ready');
            } else {
              setLoadState('loading');
              setAttempt((value) => value + 1);
            }
          }}
          style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
        >
          <Text style={styles.primaryButtonText}>Try again</Text>
        </Pressable>
      </ScrollView>
    );
  }

  const nameSuffix = (member: LedgerMember): string =>
    member.userId === currentUserId ? ' (You)' : member.status === 'former' ? ' (former)' : '';
  const amountPaise = form.mode === 'fixed' ? parseAmountToPaise(form.amountText) : null;
  const assignedPaise = form.participantIds.reduce(
    (sum, userId) => sum + (parseAmountToPaise(form.shareTexts[userId] ?? '') ?? 0),
    0,
  );
  const remainingPaise =
    amountPaise !== null && amountPaise > 0 ? amountPaise - assignedPaise : null;
  const formDueDayValue = Number(form.dueDayText.trim());
  const formDueDayInvalid =
    !Number.isInteger(formDueDayValue) || formDueDayValue < 1 || formDueDayValue > 28;

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.headerRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            hitSlop={4}
            onPress={handleBack}
            style={styles.backButton}
          >
            <View style={styles.backCircle}>
              <Text style={styles.backChevron}>‹</Text>
            </View>
          </Pressable>
          <View style={styles.grow}>
            <Text style={styles.title}>Recurring bills</Text>
            <Text style={styles.subtitle}>for {ledgerName ?? 'this ledger'}</Text>
          </View>
        </View>

        <Text style={styles.intro}>
          Fixed bills log themselves on their due day. Variable bills remind you to enter the
          amount. Any member can create, edit, or pause a bill.
        </Text>

        {myStatus === 'active' && !formOpen ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Create a recurring bill"
            disabled={busyIds.size > 0}
            onPress={openCreateForm}
            style={({ pressed }) => [
              styles.primaryButton,
              styles.createButton,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.primaryButtonText}>+ New recurring bill</Text>
          </Pressable>
        ) : null}

        {actionError ? (
          <Text accessibilityRole="alert" style={styles.errorText}>
            {actionError}
          </Text>
        ) : null}

        {formOpen ? (
          <View style={styles.card}>
            <Text style={styles.heading}>{editingId ? 'Edit bill' : 'New bill'}</Text>

            <Text style={styles.fieldLabel}>How it repeats</Text>
            <View style={styles.modeRow}>
              {(
                [
                  ['fixed', 'Fixed amount'],
                  ['variable', 'Variable amount'],
                ] as const
              ).map(([mode, label]) => (
                <Pressable
                  key={mode}
                  accessibilityRole="radio"
                  accessibilityLabel={label}
                  accessibilityState={{ selected: form.mode === mode }}
                  disabled={saving}
                  onPress={() =>
                    setForm((previous) => ({
                      ...previous,
                      mode,
                      splitMode: mode === 'variable' ? 'equal' : previous.splitMode,
                    }))
                  }
                  style={[styles.categoryChip, form.mode === mode && styles.categoryChipSelected]}
                >
                  <Text
                    style={[
                      styles.categoryChipText,
                      form.mode === mode && styles.categoryChipTextSelected,
                    ]}
                  >
                    {label}
                  </Text>
                </Pressable>
              ))}
            </View>
            <Text style={styles.mutedText}>
              {form.mode === 'fixed'
                ? 'Logs itself with this amount every month.'
                : 'Reminds the usual payer to enter the amount on the due day.'}
            </Text>

            <Text style={styles.fieldLabel}>Due day of the month</Text>
            <TextInput
              accessibilityLabel="Due day, 1 to 28"
              editable={!saving}
              keyboardType="number-pad"
              maxLength={2}
              onBlur={() => setTouchedDueDay(true)}
              onChangeText={(text) => setForm((previous) => ({ ...previous, dueDayText: text }))}
              placeholder="1"
              placeholderTextColor={colors.inkMuted}
              style={styles.input}
              value={form.dueDayText}
            />
            <Text style={styles.mutedText}>1 to 28. Default 1 warns you ahead of rent day.</Text>
            {touchedDueDay && formDueDayInvalid ? (
              <Text accessibilityRole="alert" style={styles.errorText}>
                The due day must be a whole number from 1 to 28.
              </Text>
            ) : null}

            {form.mode === 'fixed' ? (
              <>
                <Text style={styles.fieldLabel}>Amount in rupees</Text>
                <TextInput
                  accessibilityLabel="Amount in rupees"
                  editable={!saving}
                  keyboardType="decimal-pad"
                  onBlur={() => setTouchedAmount(true)}
                  onChangeText={(text) =>
                    setForm((previous) => ({ ...previous, amountText: text }))
                  }
                  placeholder="0"
                  placeholderTextColor={colors.inkMuted}
                  style={styles.amountInput}
                  value={form.amountText}
                />
                {touchedAmount && (amountPaise === null || amountPaise <= 0) ? (
                  <Text accessibilityRole="alert" style={styles.errorText}>
                    Enter an amount greater than zero.
                  </Text>
                ) : null}
              </>
            ) : null}

            <Text style={styles.heading}>Who usually pays</Text>
            {activeMembers.map((member) => (
              <MemberRow
                key={`payer-${member.userId}`}
                label={`${member.name}${nameSuffix(member)}`}
                selected={form.paidById === member.userId}
                selectionKind="radio"
                disabled={saving}
                onPress={() => setForm((previous) => ({ ...previous, paidById: member.userId }))}
              />
            ))}

            <Text style={styles.heading}>Who shares it</Text>
            {form.mode === 'fixed' ? (
              <View style={styles.modeRow}>
                <Pressable
                  accessibilityRole="radio"
                  accessibilityLabel="Split equally"
                  accessibilityState={{ selected: form.splitMode === 'equal' }}
                  disabled={saving}
                  onPress={() => setForm((previous) => ({ ...previous, splitMode: 'equal' }))}
                  style={[
                    styles.categoryChip,
                    form.splitMode === 'equal' && styles.categoryChipSelected,
                  ]}
                >
                  <Text
                    style={[
                      styles.categoryChipText,
                      form.splitMode === 'equal' && styles.categoryChipTextSelected,
                    ]}
                  >
                    Equal
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="radio"
                  accessibilityLabel="Exact amounts per person"
                  accessibilityState={{ selected: form.splitMode === 'exact' }}
                  disabled={saving}
                  onPress={() => setForm((previous) => ({ ...previous, splitMode: 'exact' }))}
                  style={[
                    styles.categoryChip,
                    form.splitMode === 'exact' && styles.categoryChipSelected,
                  ]}
                >
                  <Text
                    style={[
                      styles.categoryChipText,
                      form.splitMode === 'exact' && styles.categoryChipTextSelected,
                    ]}
                  >
                    Exact amounts
                  </Text>
                </Pressable>
              </View>
            ) : null}
            {members.map((member) => {
              const isSelected = form.participantIds.includes(member.userId);
              if (form.mode === 'fixed' && form.splitMode === 'exact' && isSelected) {
                return (
                  <View key={`share-${member.userId}`} style={styles.shareRow}>
                    <Pressable
                      accessibilityRole="checkbox"
                      accessibilityLabel={`${member.name}${nameSuffix(member)}, remove from bill`}
                      accessibilityState={{ checked: isSelected, selected: isSelected }}
                      disabled={saving}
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
                      editable={!saving}
                      keyboardType="decimal-pad"
                      onChangeText={(text) =>
                        setForm((previous) => ({
                          ...previous,
                          shareTexts: { ...previous.shareTexts, [member.userId]: text },
                        }))
                      }
                      placeholder="0"
                      placeholderTextColor={colors.inkMuted}
                      style={styles.shareInput}
                      value={form.shareTexts[member.userId] ?? ''}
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
                  disabled={saving}
                  onPress={() => toggleParticipant(member.userId)}
                />
              );
            })}
            {form.mode === 'fixed' && form.splitMode === 'exact' ? (
              <>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Fill shares equally"
                  hitSlop={8}
                  disabled={saving}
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
            ) : (
              <Text style={styles.mutedText}>
                {form.participantIds.length} of {members.length} sharing
                {form.mode === 'variable'
                  ? ' · the payer enters shares at entry time'
                  : ' · split equally'}
              </Text>
            )}

            <Text style={styles.heading}>Category</Text>
            <View style={styles.chipRow}>
              {EXPENSE_CATEGORY_KEYS.map((key) => {
                const isSelected = form.category === key;
                return (
                  <Pressable
                    key={key}
                    accessibilityRole="radio"
                    accessibilityLabel={labelOfCategory(key)}
                    accessibilityState={{ selected: isSelected }}
                    disabled={saving}
                    onPress={() => setForm((previous) => ({ ...previous, category: key }))}
                    style={[styles.categoryChip, isSelected && styles.categoryChipSelected]}
                  >
                    <Text
                      style={[
                        styles.categoryChipText,
                        isSelected && styles.categoryChipTextSelected,
                      ]}
                    >
                      {labelOfCategory(key)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.fieldLabel}>Note (optional)</Text>
            <TextInput
              accessibilityLabel="Bill note"
              editable={!saving}
              maxLength={280}
              onChangeText={(text) => setForm((previous) => ({ ...previous, note: text }))}
              placeholder="What is it for?"
              placeholderTextColor={colors.inkMuted}
              style={styles.input}
              value={form.note}
            />

            {formError ? (
              <Text accessibilityRole="alert" style={styles.errorText}>
                {formError}
              </Text>
            ) : null}

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={editingId ? 'Save bill changes' : 'Save recurring bill'}
              disabled={saving}
              onPress={() => void handleSave()}
              style={({ pressed }) => [
                styles.primaryButton,
                styles.formSaveButton,
                pressed && styles.pressed,
                saving && styles.busyButton,
              ]}
            >
              <Text style={styles.primaryButtonText}>
                {saving ? 'Saving…' : editingId ? 'Save changes' : 'Save bill'}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cancel"
              disabled={saving}
              onPress={() => {
                setFormOpen(false);
                setEditingId(null);
                setFormError(null);
              }}
              style={({ pressed }) => [styles.cancelButton, pressed && styles.pressed]}
            >
              <Text style={styles.cancelText}>Cancel</Text>
            </Pressable>
          </View>
        ) : null}

        <Text style={[styles.caption, styles.sectionLabel]}>Current bills</Text>

        {templates.length === 0 ? (
          <View style={styles.card}>
            <Text style={styles.cardText}>
              No recurring bills yet. Add rent, the maid, or internet once and let it repeat.
            </Text>
          </View>
        ) : (
          <View style={styles.templateList}>
            {templates.map((template) => (
              <View
                key={template.id}
                style={[styles.card, styles.templateCard, template.paused && styles.templatePaused]}
              >
                <View style={styles.templateTopRow}>
                  <Text style={styles.templateTitle}>
                    {labelOfCategory(template.category)}
                    {template.note ? ` · ${template.note}` : ''}
                  </Text>
                  {template.paused ? <Text style={styles.pausedBadge}>Paused</Text> : null}
                </View>
                <Text style={styles.templateMeta}>
                  {template.mode === 'fixed'
                    ? `${formatPaise(template.amountPaise ?? 0)} on the ${template.dueDay}th · auto-logs`
                    : `On the ${template.dueDay}th · remind ${template.paidByName}`}
                </Text>
                <Text style={styles.templateMeta}>
                  {`Pays ${template.paidByName} · ${template.participantIds.length} sharing`}
                </Text>
                {myStatus === 'active' ? (
                  <View style={styles.templateActions}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Edit ${labelOfCategory(template.category)} bill`}
                      disabled={busyIds.size > 0 || formOpen}
                      onPress={() => openEditForm(template)}
                      style={({ pressed }) => [styles.outlinedButton, pressed && styles.pressed]}
                    >
                      <Text style={styles.outlinedButtonText}>Edit</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={template.paused ? 'Resume bill' : 'Pause bill'}
                      disabled={busyIds.has(template.id) || formOpen || saving}
                      onPress={() => void handlePauseToggle(template)}
                      style={({ pressed }) => [
                        styles.outlinedButton,
                        pressed && styles.pressed,
                        busyIds.has(template.id) && styles.busyButton,
                      ]}
                    >
                      <Text style={styles.outlinedButtonText}>
                        {busyIds.has(template.id)
                          ? 'Working…'
                          : template.paused
                            ? 'Resume'
                            : 'Pause'}
                      </Text>
                    </Pressable>
                  </View>
                ) : null}
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </View>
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
  content: {
    gap: spacing.md,
    padding: spacing.md,
    paddingBottom: spacing.xl,
  },
  headerRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
  },
  backButton: {
    alignItems: 'center',
    height: 44,
    justifyContent: 'center',
    width: 44,
  },
  backCircle: {
    alignItems: 'center',
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderRadius: 19,
    borderWidth: 1,
    height: 38,
    justifyContent: 'center',
    width: 38,
  },
  backChevron: {
    color: colors.ink,
    fontSize: 24,
    lineHeight: 26,
  },
  grow: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    color: colors.ink,
    fontSize: fontSize.title,
    fontWeight: '700',
  },
  subtitle: {
    color: colors.inkMuted,
    fontSize: fontSize.caption,
  },
  intro: {
    color: colors.inkMuted,
    fontSize: fontSize.body,
    lineHeight: 21,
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
    marginTop: spacing.md,
  },
  fieldLabel: {
    color: colors.ink,
    fontSize: fontSize.body,
    fontWeight: '600',
    marginTop: spacing.md,
  },
  caption: {
    color: colors.inkMuted,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  sectionLabel: {
    marginTop: spacing.sm,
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
  createButton: {
    marginTop: spacing.sm,
  },
  formSaveButton: {
    marginTop: spacing.lg,
  },
  cancelButton: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    marginTop: spacing.sm,
  },
  cancelText: {
    color: colors.inkMuted,
    fontSize: fontSize.body,
    fontWeight: '600',
  },
  errorText: {
    color: colors.youOwe,
    fontSize: fontSize.body,
    fontWeight: '600',
    marginTop: spacing.sm,
  },
  card: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderRadius: radius.card,
    borderWidth: 1,
    marginTop: spacing.sm,
    padding: spacing.md,
  },
  cardText: {
    color: colors.ink,
    fontSize: fontSize.body,
    lineHeight: 21,
  },
  templateList: {
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  templateCard: {
    marginTop: 0,
  },
  templatePaused: {
    opacity: 0.65,
  },
  templateTopRow: {
    alignItems: 'baseline',
    flexDirection: 'row',
    gap: spacing.sm,
    justifyContent: 'space-between',
  },
  templateTitle: {
    color: colors.ink,
    flexShrink: 1,
    fontSize: fontSize.body,
    fontWeight: '700',
  },
  pausedBadge: {
    backgroundColor: colors.butter,
    borderRadius: radius.pill,
    color: colors.tagInkOnButter,
    fontSize: fontSize.caption,
    fontWeight: '700',
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  templateMeta: {
    color: colors.inkMuted,
    fontSize: fontSize.caption,
    marginTop: spacing.xs,
  },
  templateActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  outlinedButton: {
    alignItems: 'center',
    borderColor: colors.accent,
    borderRadius: radius.pill,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: spacing.md,
  },
  outlinedButtonText: {
    color: colors.accent,
    fontSize: 13,
    fontWeight: '700',
  },
  modeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  categoryChip: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderRadius: radius.chip,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  categoryChipSelected: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  categoryChipText: {
    color: colors.ink,
    fontSize: fontSize.caption,
    fontWeight: '600',
  },
  categoryChipTextSelected: {
    color: colors.card,
  },
  input: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderRadius: radius.chip,
    borderWidth: 1,
    color: colors.ink,
    fontSize: fontSize.body,
    marginTop: spacing.sm,
    minHeight: 48,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  amountInput: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderRadius: radius.chip,
    borderWidth: 1,
    color: colors.ink,
    fontSize: fontSize.amount,
    fontWeight: '700',
    marginTop: spacing.sm,
    minHeight: 56,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  memberRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
    minHeight: 44,
    marginTop: spacing.xs,
  },
  selectionBox: {
    alignItems: 'center',
    borderColor: colors.border,
    borderRadius: 6,
    borderWidth: 2,
    height: 22,
    justifyContent: 'center',
    width: 22,
  },
  radioBox: {
    borderRadius: 11,
  },
  selectionBoxSelected: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  selectionMark: {
    color: colors.card,
    fontSize: 13,
    fontWeight: '700',
  },
  shareRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  shareToggle: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    gap: spacing.sm,
    minHeight: 44,
  },
  shareInput: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderRadius: radius.chip,
    borderWidth: 1,
    color: colors.ink,
    fontSize: fontSize.body,
    minHeight: 44,
    paddingHorizontal: spacing.sm,
    width: 96,
  },
  equalizeButton: {
    marginTop: spacing.sm,
    minHeight: 32,
    justifyContent: 'center',
  },
  linkText: {
    color: colors.accent,
    fontSize: fontSize.body,
    fontWeight: '700',
  },
  shareOkText: {
    color: colors.owedToYou,
  },
  shareOverText: {
    color: colors.youOwe,
  },
  pressed: {
    opacity: 0.85,
  },
  busyButton: {
    opacity: 0.6,
  },
});
