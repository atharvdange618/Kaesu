import { useAuth, useUser } from '@clerk/expo';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';

import { ConfirmDialog } from '@/components/ConfirmDialog';
import { KaesuBrand } from '@/components/KaesuBrand';
import { LoadingScreen } from '@/components/LoadingScreen';
import { colors, fontSize, radius, spacing } from '@/constants/theme';
import { createApiClient, resolveApiBaseUrl, type LedgerInvite } from '@/lib/api';
import { formatDateLabel, toDateString } from '@/lib/format';
import { ledgerErrorMessage, useLedgerData } from '@/lib/ledger-data';
import { goHome } from '@/lib/navigation';
import { inviteShareMessage } from '../../../shared/invites';

const apiBaseUrl = resolveApiBaseUrl(process.env.EXPO_PUBLIC_API_URL, Platform.OS);

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? '';
}

/** Server timestamps are UTC ISO; label them by local day, not UTC date. */
function inviteDayLabel(iso: string): string {
  return formatDateLabel(toDateString(new Date(iso)));
}

export default function InvitesScreenRoute() {
  const { getToken, isLoaded, isSignedIn } = useAuth();
  const params = useLocalSearchParams<{ ledgerId?: string | string[] }>();
  const ledgerId = firstParam(params.ledgerId);

  if (!isLoaded) {
    return (
      <LoadingScreen
        title="Getting your account ready"
        description="Checking your sign-in before opening this ledger’s invites."
        tip="Invite links expire after seven days and can be revoked."
      />
    );
  }

  if (!isSignedIn) {
    return (
      <Redirect
        href={{
          pathname: '/sign-in',
          params: { redirect: `/invites?ledgerId=${ledgerId}` },
        }}
      />
    );
  }

  return <InvitesScreen ledgerId={ledgerId} getToken={getToken} />;
}

function InvitesScreen({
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

  const [invites, setInvites] = useState<LedgerInvite[]>([]);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [creating, setCreating] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<LedgerInvite | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [loadNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!ledgerId) {
      return;
    }
    let cancelled = false;
    async function load(): Promise<void> {
      try {
        const client = createApiClient({ baseUrl: apiBaseUrl, getToken });
        const list = await client.listInvites(ledgerId);
        if (cancelled) {
          return;
        }
        setInvites(list);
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

  const handleBack = (): void => {
    if (router.canGoBack()) {
      router.back();
    } else {
      goHome(router);
    }
  };

  const handleCreate = async (): Promise<void> => {
    setActionError(null);
    setCreating(true);
    try {
      const client = createApiClient({ baseUrl: apiBaseUrl, getToken });
      await client.createInvite(ledgerId);
      const list = await client.listInvites(ledgerId);
      setInvites(list);
    } catch (error) {
      console.error('Creating invite failed', error);
      setActionError(ledgerErrorMessage(error));
    } finally {
      setCreating(false);
    }
  };

  const handleShare = (invite: LedgerInvite): void => {
    void Share.share({
      title: 'Join my Kaesu ledger',
      message: inviteShareMessage(invite.code, ledgerName),
    }).catch((error: unknown) => {
      console.error('Sharing invite failed', error);
    });
  };

  const handleRevokeConfirmed = async (): Promise<void> => {
    if (!revokeTarget) {
      return;
    }
    setRevoking(true);
    try {
      const client = createApiClient({ baseUrl: apiBaseUrl, getToken });
      await client.revokeInvite(ledgerId, revokeTarget.id);
      setInvites((current) => current.filter((invite) => invite.id !== revokeTarget.id));
      setRevokeTarget(null);
    } catch (error) {
      console.error('Revoking invite failed', error);
      setActionError(ledgerErrorMessage(error));
      setRevokeTarget(null);
    } finally {
      setRevoking(false);
    }
  };

  if (!ledgerId) {
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <KaesuBrand textStyle={styles.title} />
        <View style={styles.card}>
          <Text style={styles.cardText}>
            This invite link is incomplete. Open it from the ledger drawer on the home screen.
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
        title="Preparing your invites"
        variant="skeleton"
        description="Checking the active links for this ledger."
        tip="Invite links expire after seven days and can be revoked."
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
          accessibilityLabel="Retry loading invites"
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
            <Text style={styles.title}>Invite people</Text>
            <Text style={styles.subtitle}>to {ledgerName ?? 'this ledger'}</Text>
          </View>
        </View>

        <Text style={styles.intro}>
          Share a link and anyone who signs in with it joins this ledger. Links stay valid for 7
          days. Reuse a link below instead of creating new ones.
        </Text>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Create a new invite"
          disabled={creating}
          onPress={() => void handleCreate()}
          style={({ pressed }) => [
            styles.primaryButton,
            styles.createButton,
            pressed && styles.pressed,
            creating && styles.busyButton,
          ]}
        >
          <Text style={styles.primaryButtonText}>
            {creating ? 'Creating…' : 'Create new invite'}
          </Text>
        </Pressable>

        {actionError ? (
          <Text accessibilityRole="alert" style={styles.errorText}>
            {actionError}
          </Text>
        ) : null}

        <Text style={[styles.caption, styles.sectionLabel]}>Current invites</Text>

        {invites.length === 0 ? (
          <View style={styles.card}>
            <Text style={styles.cardText}>
              No invites yet. Create one above and share the link with your roommates.
            </Text>
          </View>
        ) : (
          <View style={styles.inviteList}>
            {invites.map((invite) => {
              const expired =
                invite.expiresAt !== null && Date.parse(invite.expiresAt) <= loadNowMs;
              const creatorLabel =
                invite.createdById === currentUserId ? 'You' : invite.createdByName;
              return (
                <View
                  key={invite.id}
                  style={[styles.card, styles.inviteCard, expired && styles.inviteExpired]}
                >
                  <View style={styles.inviteTopRow}>
                    <Text style={styles.inviteCreator}>{creatorLabel}</Text>
                    <Text style={styles.inviteDate}>
                      {`Created ${inviteDayLabel(invite.createdAt)}`}
                    </Text>
                  </View>
                  <Text style={[styles.inviteMeta, expired && styles.inviteMetaExpired]}>
                    {invite.expiresAt
                      ? `${expired ? 'Expired' : 'Expires'} ${inviteDayLabel(invite.expiresAt)}`
                      : 'No expiry'}
                  </Text>
                  {!expired ? (
                    <View style={styles.inviteActions}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Share invite created by ${creatorLabel}`}
                        hitSlop={4}
                        onPress={() => handleShare(invite)}
                        style={({ pressed }) => [styles.shareButton, pressed && styles.pressed]}
                      >
                        <Text style={styles.shareButtonText}>Share</Text>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Revoke invite"
                        hitSlop={4}
                        onPress={() => setRevokeTarget(invite)}
                        style={({ pressed }) => [styles.revokeButton, pressed && styles.pressed]}
                      >
                        <Text style={styles.revokeText}>Revoke</Text>
                      </Pressable>
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>

      <ConfirmDialog
        busyLabel="Revoking…"
        cancelLabel="Cancel"
        confirmBusy={revoking}
        confirmLabel="Revoke invite"
        destructive
        message="Anyone with this link will no longer be able to join this ledger."
        onCancel={() => setRevokeTarget(null)}
        onConfirm={() => void handleRevokeConfirmed()}
        title="Revoke this invite?"
        visible={revokeTarget !== null}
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
  mutedText: {
    color: colors.inkMuted,
    fontSize: fontSize.body,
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
    marginTop: spacing.md,
  },
  errorText: {
    color: colors.youOwe,
    fontSize: fontSize.body,
    fontWeight: '600',
    marginTop: spacing.sm,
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
  inviteList: {
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  inviteCard: {
    marginTop: 0,
  },
  inviteExpired: {
    opacity: 0.65,
  },
  inviteTopRow: {
    alignItems: 'baseline',
    flexDirection: 'row',
    gap: spacing.sm,
    justifyContent: 'space-between',
  },
  inviteCreator: {
    color: colors.ink,
    flexShrink: 1,
    fontSize: fontSize.body,
    fontWeight: '600',
  },
  inviteDate: {
    color: colors.inkMuted,
    fontSize: fontSize.caption,
  },
  inviteMeta: {
    color: colors.inkMuted,
    fontSize: fontSize.caption,
    marginTop: spacing.xs,
  },
  inviteMetaExpired: {
    color: colors.youOwe,
  },
  inviteActions: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  shareButton: {
    alignItems: 'center',
    borderColor: colors.accent,
    borderRadius: radius.pill,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: spacing.md,
  },
  shareButtonText: {
    color: colors.accent,
    fontSize: 13,
    fontWeight: '700',
  },
  revokeButton: {
    alignItems: 'center',
    backgroundColor: colors.danger,
    borderRadius: radius.pill,
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: spacing.md,
  },
  revokeText: {
    color: colors.card,
    fontSize: 13,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.85,
  },
  busyButton: {
    opacity: 0.6,
  },
});
