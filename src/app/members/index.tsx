import { useAuth, useUser } from '@clerk/expo';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/Avatar';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { KaesuBrand } from '@/components/KaesuBrand';
import { LoadingScreen } from '@/components/LoadingScreen';
import { colors, fontSize, radius, spacing } from '@/constants/theme';
import { createApiClient, resolveApiBaseUrl, type LedgerMember } from '@/lib/api';
import { ledgerErrorMessage, useLedgerData } from '@/lib/ledger-data';
import { goHome } from '@/lib/navigation';

const apiBaseUrl = resolveApiBaseUrl(process.env.EXPO_PUBLIC_API_URL, Platform.OS);

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? '';
}

export default function MembersScreenRoute() {
  const { getToken, isLoaded, isSignedIn } = useAuth();
  const params = useLocalSearchParams<{ ledgerId?: string | string[] }>();
  const ledgerId = firstParam(params.ledgerId);

  if (!isLoaded) {
    return (
      <LoadingScreen
        title="Getting your account ready"
        description="Checking your sign-in before opening this ledger’s members."
        tip="Former members keep their balances and history."
      />
    );
  }

  if (!isSignedIn) {
    return (
      <Redirect
        href={{
          pathname: '/sign-in',
          params: { redirect: `/members?ledgerId=${ledgerId}` },
        }}
      />
    );
  }

  return <MembersScreen ledgerId={ledgerId} getToken={getToken} />;
}

/**
 * D-018: any active member can mark another member former, and a member can
 * leave on their own. Removal never blocks on a balance; the departing member
 * keeps it and can still settle.
 */
function MembersScreen({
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

  const seededMembers =
    data.state.kind === 'ready' && data.state.data.ledger.id === ledgerId
      ? data.state.data.members
      : null;

  const [members, setMembers] = useState<LedgerMember[]>(() => seededMembers ?? []);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>(() =>
    seededMembers ? 'ready' : 'loading',
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [actionError, setActionError] = useState<string | null>(null);
  const [target, setTarget] = useState<LedgerMember | null>(null);
  const seededSnapshotRef = useRef<LedgerMember[] | null>(seededMembers);

  useEffect(() => {
    if (!ledgerId || seededSnapshotRef.current) {
      return;
    }
    let cancelled = false;
    async function load(): Promise<void> {
      try {
        const client = createApiClient({ baseUrl: apiBaseUrl, getToken });
        const detail = await client.getLedger(ledgerId);
        if (cancelled) {
          return;
        }
        setMembers(detail.members);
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

  const ledgerName =
    data.state.kind === 'ready'
      ? (data.state.data.ledgers.find((ledger) => ledger.id === ledgerId)?.name ?? null)
      : null;

  const myStatus = members.find((member) => member.userId === currentUserId)?.status ?? 'active';

  const handleBack = (): void => {
    if (router.canGoBack()) {
      router.back();
    } else {
      goHome(router);
    }
  };

  const handleActConfirmed = async (): Promise<void> => {
    if (!target) {
      return;
    }
    const member = target;
    setMembers((current) =>
      current.map((entry) =>
        entry.userId === member.userId ? { ...entry, status: 'former' as const } : entry,
      ),
    );
    setTarget(null);
    try {
      const client = createApiClient({ baseUrl: apiBaseUrl, getToken });
      await client.markMemberFormer(ledgerId, member.userId);
      // Statuses feed default splits and balances on the home screen.
      data.forceRefresh();
    } catch (error) {
      console.error('Marking a member former failed', error);
      setMembers((current) =>
        current.map((entry) =>
          entry.userId === member.userId ? { ...entry, status: 'active' as const } : entry,
        ),
      );
      setActionError(ledgerErrorMessage(error));
    }
  };

  if (!ledgerId) {
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <KaesuBrand textStyle={styles.title} />
        <View style={styles.card}>
          <Text style={styles.cardText}>
            This page is incomplete. Open it from the ledger drawer on the home screen.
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
        title="Loading members"
        variant="skeleton"
        description="Fetching everyone in this ledger."
        tip="Former members keep their balances and history."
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
          accessibilityLabel="Retry loading members"
          onPress={() => {
            const snapshot = seededSnapshotRef.current;
            if (snapshot) {
              setMembers(snapshot);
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

  const activeMembers = members.filter((member) => member.status === 'active');
  const formerMembers = members.filter((member) => member.status === 'former');

  const renderMember = (member: LedgerMember): React.ReactNode => {
    const isMe = member.userId === currentUserId;
    const isFormer = member.status === 'former';
    const canAct = !isFormer && (isMe || myStatus === 'active');
    return (
      <View
        key={member.userId}
        style={[styles.card, styles.memberCard, isFormer && styles.memberFormer]}
      >
        <View style={styles.memberRow}>
          <Avatar name={member.name} size={36} tint={isMe ? 'me' : 'other'} />
          <View style={styles.grow}>
            <Text style={styles.memberName}>
              {member.name}
              {isMe ? ' (You)' : ''}
            </Text>
            <Text style={styles.memberEmail} numberOfLines={1}>
              {member.email}
            </Text>
          </View>
          {isFormer ? <Text style={styles.formerTag}>Former</Text> : null}
        </View>
        {canAct ? (
          <View style={styles.memberActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={isMe ? 'Leave this ledger' : `Mark ${member.name} as former`}
              hitSlop={4}
              onPress={() => setTarget(member)}
              style={({ pressed }) => [styles.markButton, pressed && styles.pressed]}
            >
              <Text style={styles.markButtonText}>{isMe ? 'Leave' : 'Mark as former'}</Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    );
  };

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
            <Text style={styles.title}>Members</Text>
            <Text style={styles.subtitle}>of {ledgerName ?? 'this ledger'}</Text>
          </View>
        </View>

        <Text style={styles.intro}>
          Mark someone former when they move out. They keep every balance they already have and can
          still settle up, but new expenses stop including them by default. You can always invite
          them back with a new link.
        </Text>

        {actionError ? (
          <Text accessibilityRole="alert" style={styles.errorText}>
            {actionError}
          </Text>
        ) : null}

        <Text style={[styles.caption, styles.sectionLabel]}>Active members</Text>
        {activeMembers.length === 0 ? (
          <View style={styles.card}>
            <Text style={styles.cardText}>No active members in this ledger.</Text>
          </View>
        ) : (
          <View style={styles.memberList}>{activeMembers.map(renderMember)}</View>
        )}

        {formerMembers.length > 0 ? (
          <>
            <Text style={[styles.caption, styles.sectionLabel]}>Former members</Text>
            <View style={styles.memberList}>{formerMembers.map(renderMember)}</View>
          </>
        ) : null}
      </ScrollView>

      <ConfirmDialog
        cancelLabel="Cancel"
        confirmLabel={target?.userId === currentUserId ? 'Leave ledger' : 'Mark as former'}
        destructive
        message={
          target?.userId === currentUserId
            ? 'You keep your balances and history in this ledger, and can rejoin with a new invite link.'
            : `${target?.name ?? 'This member'} keeps their balances and history, and stops appearing in new expense splits.`
        }
        onCancel={() => setTarget(null)}
        onConfirm={() => void handleActConfirmed()}
        title={
          target?.userId === currentUserId
            ? 'Leave this ledger?'
            : `Mark ${target?.name ?? 'this member'} as former?`
        }
        visible={target !== null}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    backgroundColor: colors.background,
    flex: 1,
  },
  content: {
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
    marginTop: spacing.md,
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
  caption: {
    color: colors.inkMuted,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  sectionLabel: {
    marginTop: spacing.lg,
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
  },
  memberList: {
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  memberCard: {
    marginTop: 0,
  },
  memberFormer: {
    opacity: 0.7,
  },
  memberRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
  },
  memberName: {
    color: colors.ink,
    fontSize: fontSize.body,
    fontWeight: '600',
  },
  memberEmail: {
    color: colors.inkMuted,
    fontSize: fontSize.caption,
  },
  formerTag: {
    backgroundColor: colors.surface,
    borderRadius: radius.chip,
    color: colors.ink,
    fontSize: fontSize.caption,
    fontWeight: '700',
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    overflow: 'hidden',
  },
  memberActions: {
    alignItems: 'flex-end',
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: spacing.sm,
  },
  markButton: {
    alignItems: 'center',
    borderColor: colors.danger,
    borderRadius: radius.pill,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: spacing.md,
  },
  markButtonText: {
    color: colors.danger,
    fontSize: 13,
    fontWeight: '700',
  },
  errorText: {
    color: colors.youOwe,
    fontSize: fontSize.body,
    fontWeight: '600',
    marginTop: spacing.sm,
  },
  pressed: {
    opacity: 0.85,
  },
});
