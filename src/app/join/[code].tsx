import { useAuth } from '@clerk/expo';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { colors, fontSize, radius, spacing } from '@/constants/theme';
import { KaesuBrand } from '@/components/KaesuBrand';
import { LoadingScreen } from '@/components/LoadingScreen';
import { ApiClientError, createApiClient, newIdempotencyKey, resolveApiBaseUrl } from '@/lib/api';
import { goHome } from '@/lib/navigation';
import { useLedgerData } from '@/lib/ledger-data';
import { acceptInviteAndRefresh } from '@/lib/ledger-actions';
import { isInviteCode } from '../../../shared/invites';

const apiBaseUrl = resolveApiBaseUrl(process.env.EXPO_PUBLIC_API_URL, Platform.OS);

export default function JoinLedger() {
  const router = useRouter();
  const data = useLedgerData();
  const { getToken, isLoaded, isSignedIn } = useAuth();
  const params = useLocalSearchParams<{ code?: string | string[] }>();
  const code = (Array.isArray(params.code) ? params.code[0] : params.code) ?? '';

  const submitKeyRef = useRef<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [joinedName, setJoinedName] = useState<string | null>(null);

  if (!isLoaded) {
    return (
      <LoadingScreen
        title="Opening your invite"
        description="Confirming your sign-in before loading the ledger."
        tip="Joining a ledger adds its expenses and repayments to your activity."
      />
    );
  }

  if (!isInviteCode(code)) {
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <KaesuBrand textStyle={styles.title} />
          <Text style={styles.subtitle}>You were invited to a ledger.</Text>
        </View>
        <View style={styles.form}>
          <Text style={styles.bodyText}>
            This invite link has an invalid code. Ask the person who invited you to send the link
            again.
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back to your ledger"
            onPress={() => goHome(router)}
            style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
          >
            <Text style={styles.primaryButtonText}>Back to your ledger</Text>
          </Pressable>
        </View>
      </ScrollView>
    );
  }

  if (!isSignedIn) {
    return <Redirect href={{ pathname: '/sign-in', params: { redirect: `/join/${code}` } }} />;
  }

  const handleJoin = async (): Promise<void> => {
    setErrorMessage(null);
    setJoining(true);
    try {
      const client = createApiClient({ baseUrl: apiBaseUrl, getToken });
      const key = submitKeyRef.current ?? newIdempotencyKey();
      submitKeyRef.current = key;
      const ledger = await acceptInviteAndRefresh(client, code, key, data.forceRefresh);
      setJoinedName(ledger.name);
    } catch (error) {
      if (error instanceof ApiClientError && error.status === 401) {
        setErrorMessage('Your session has expired. Sign out and sign in again.');
      } else if (error instanceof ApiClientError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage('Something went wrong while joining. Try again.');
      }
    } finally {
      setJoining(false);
    }
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <KaesuBrand textStyle={styles.title} />
        <Text style={styles.subtitle}>You were invited to a ledger.</Text>
      </View>

      {joinedName ? (
        <View style={styles.form}>
          <Text accessibilityRole="alert" style={styles.successText}>
            You joined {joinedName}.
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Go to your ledger"
            onPress={() => goHome(router)}
            style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
          >
            <Text style={styles.primaryButtonText}>Go to your ledger</Text>
          </Pressable>
        </View>
      ) : (
        <View style={styles.form}>
          <Text style={styles.bodyText}>
            Joining makes you an active member: you can log expenses, settle up, and see balances.
          </Text>
          <View style={styles.codeCard}>
            <Text style={styles.codeLabel}>Invite code</Text>
            <Text selectable style={styles.codeText}>
              {code}
            </Text>
          </View>
          {errorMessage ? (
            <Text accessibilityRole="alert" style={styles.errorText}>
              {errorMessage}
            </Text>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Join ledger"
            disabled={joining}
            onPress={() => void handleJoin()}
            style={({ pressed }) => [
              styles.primaryButton,
              pressed && styles.pressed,
              joining && styles.busyButton,
            ]}
          >
            <Text style={styles.primaryButtonText}>{joining ? 'Joining…' : 'Join ledger'}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Not now"
            disabled={joining}
            hitSlop={8}
            onPress={() => goHome(router)}
            style={styles.linkButton}
          >
            <Text style={styles.linkText}>Not now</Text>
          </Pressable>
        </View>
      )}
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
  form: {
    gap: spacing.md,
  },
  codeCard: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderRadius: radius.card,
    borderWidth: 1,
    gap: spacing.xs,
    padding: spacing.md,
  },
  codeLabel: {
    color: colors.inkMuted,
    fontSize: fontSize.caption,
    fontWeight: '600',
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  codeText: {
    color: colors.ink,
    fontSize: fontSize.body,
    fontVariant: ['tabular-nums'],
    fontWeight: '600',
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
  pressed: {
    opacity: 0.85,
  },
  busyButton: {
    opacity: 0.6,
  },
  linkButton: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
  },
  linkText: {
    color: colors.accent,
    fontSize: fontSize.body,
    fontWeight: '600',
  },
  errorText: {
    color: colors.youOwe,
    fontSize: fontSize.body,
    fontWeight: '600',
  },
  successText: {
    color: colors.owedToYou,
    fontSize: fontSize.body,
    fontWeight: '600',
  },
});
