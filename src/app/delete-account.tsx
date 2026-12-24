import { isClerkAPIResponseError, useAuth, useClerk, useSession } from '@clerk/expo';
import * as SecureStore from 'expo-secure-store';
import { Redirect, router } from 'expo-router';
import { useEffect, useState } from 'react';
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

import { KAESU_ACCOUNT_DELETION_URL } from '@/constants/links';
import { colors, fontSize, radius, spacing } from '@/constants/theme';
import {
  ApiClientError,
  createApiClient,
  resolveApiBaseUrl,
  type AccountDeletionPreview,
} from '@/lib/api';
import { preferredClerkFactor, type ClerkFactor } from '@/lib/clerk-factors';
import { PUSH_TOKEN_KEY } from '@/lib/push';
import { formatPaise } from '@/lib/format';

const baseUrl = resolveApiBaseUrl(process.env.EXPO_PUBLIC_API_URL, Platform.OS);

function errorMessage(error: unknown): string {
  if (isClerkAPIResponseError(error)) return error.errors[0]?.longMessage ?? 'Verification failed.';
  if (error instanceof ApiClientError) return error.message;
  return 'Could not continue. Try again.';
}

export default function DeleteAccountScreen() {
  const { isLoaded, isSignedIn, getToken } = useAuth();
  const { session } = useSession();
  const { signOut } = useClerk();
  const [preview, setPreview] = useState<AccountDeletionPreview>();
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(true);
  const [factor, setFactor] = useState<ClerkFactor>();
  const [credential, setCredential] = useState('');
  const [accepted, setAccepted] = useState(false);

  async function load() {
    try {
      const result = await createApiClient({ baseUrl, getToken }).previewAccountDeletion();
      setPreview(result);
      setChoices({});
      setError(undefined);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!isSignedIn) return;
    let active = true;
    void createApiClient({ baseUrl, getToken })
      .previewAccountDeletion()
      .then((result) => {
        if (active) setPreview(result);
      })
      .catch((failure: unknown) => {
        if (active) setError(errorMessage(failure));
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [getToken, isSignedIn]);

  function reloadPreview() {
    setBusy(true);
    setError(undefined);
    void load();
  }

  async function startVerification() {
    if (!session || busy) return;
    setError(undefined);
    setBusy(true);
    try {
      const verification = await session.startVerification({ level: 'first_factor' });
      const method = preferredClerkFactor(verification.supportedFirstFactors, 'password');
      if (method === 'email_code') {
        const email = verification.supportedFirstFactors?.find(
          (candidate) => candidate.strategy === 'email_code',
        );
        if (!email) return;
        await session.prepareFirstFactorVerification({
          strategy: 'email_code',
          emailAddressId: email.emailAddressId,
        });
      } else if (!method) {
        setError('Verification is unavailable. Use the web deletion request below.');
        return;
      }
      setCredential('');
      setFactor(method);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  async function finishSignOut() {
    setBusy(true);
    try {
      await SecureStore.deleteItemAsync(PUSH_TOKEN_KEY).catch(() => undefined);
      await signOut();
      router.replace({ pathname: '/sign-in', params: { deletionAccepted: '1' } });
    } catch {
      setError('Your deletion request was accepted. Try signing out again.');
    } finally {
      setBusy(false);
    }
  }

  async function deleteAccount() {
    if (!session || !preview || !factor || busy) return;
    setError(undefined);
    setBusy(true);
    try {
      const verification = await session.attemptFirstFactorVerification(
        factor === 'password'
          ? { strategy: 'password', password: credential }
          : { strategy: 'email_code', code: credential.trim() },
      );
      if (verification.status !== 'complete') {
        setError('Complete verification before deleting your account.');
        return;
      }
      await createApiClient({
        baseUrl,
        getToken: () => getToken({ skipCache: true }),
      }).deleteAccount(
        preview.ledgers
          .filter((ledger) => ledger.hasOtherMembers)
          .map((ledger) => ({
            ledgerId: ledger.id,
            successorId: choices[ledger.id] ?? '',
          })),
      );
      setAccepted(true);
      await finishSignOut();
    } catch (failure) {
      if (failure instanceof ApiClientError && failure.status === 409) {
        setFactor(undefined);
        setCredential('');
        await load();
      }
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  if (isLoaded && !isSignedIn) return <Redirect href="/sign-in" />;

  const ready = preview?.ledgers.every(
    (ledger) => !ledger.hasOtherMembers || Boolean(choices[ledger.id]),
  );

  const needsPassword = factor === 'password';
  const hasCredential = Boolean(needsPassword ? credential : credential.trim());

  return (
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Pressable
        accessibilityRole="button"
        onPress={() => router.back()}
        disabled={busy || accepted}
      >
        <Text style={styles.link}>Back</Text>
      </Pressable>
      <Text accessibilityRole="header" style={styles.title}>
        Delete account
      </Text>
      {accepted || preview?.pending ? (
        <>
          <Text style={styles.body}>
            Your deletion request was accepted. Kaesu is finishing the removal of your sign-in
            account.
          </Text>
          <Pressable
            accessibilityRole="button"
            style={styles.button}
            disabled={busy}
            onPress={() => void finishSignOut()}
          >
            <Text style={styles.buttonText}>Sign out</Text>
          </Pressable>
        </>
      ) : (
        <>
          <Text style={styles.body}>
            Your account and private data will be removed. Shared bills and repayments stay under
            “Deleted member” where needed to preserve balances. Open balances stay as recorded.
            Recurring bills you created, pay, or share will stop.
          </Text>
          {preview?.openBalances.length ? (
            <View style={styles.card}>
              <Text style={styles.heading}>Open balances</Text>
              {preview.openBalances.map(({ id, name, netPaise }) => (
                <Text key={id} style={styles.body}>
                  {name} · {netPaise > 0 ? 'You are owed' : 'You owe'}{' '}
                  {formatPaise(Math.abs(netPaise))}
                </Text>
              ))}
            </View>
          ) : null}
          {preview?.ledgers.map((ledger) => (
            <View key={ledger.id} style={styles.card}>
              <Text style={styles.heading}>{ledger.name}</Text>
              {!ledger.hasOtherMembers ? (
                <Text style={styles.body}>Kaesu will permanently delete this ledger.</Text>
              ) : (
                <>
                  <Text style={styles.body}>
                    {ledger.successors.length
                      ? 'Choose the new owner.'
                      : 'An active member must join or rejoin before you can transfer ownership.'}
                  </Text>
                  {ledger.successors.map((member) => (
                    <Pressable
                      key={member.id}
                      accessibilityRole="radio"
                      accessibilityState={{
                        checked: choices[ledger.id] === member.id,
                        disabled: busy || Boolean(factor),
                      }}
                      disabled={busy || Boolean(factor)}
                      onPress={() =>
                        setChoices((previous) => ({ ...previous, [ledger.id]: member.id }))
                      }
                      style={[styles.choice, choices[ledger.id] === member.id && styles.selected]}
                    >
                      <Text style={styles.body}>{member.name}</Text>
                    </Pressable>
                  ))}
                </>
              )}
            </View>
          ))}
          {factor ? (
            <>
              <Text style={styles.body}>
                {needsPassword
                  ? 'Enter your password. This action is permanent.'
                  : 'Enter the code we emailed you. This action is permanent.'}
              </Text>
              <TextInput
                accessibilityLabel={needsPassword ? 'Password' : 'Verification code'}
                autoComplete={needsPassword ? 'current-password' : 'one-time-code'}
                autoCapitalize="none"
                autoCorrect={false}
                secureTextEntry={needsPassword}
                keyboardType={needsPassword ? 'default' : 'number-pad'}
                value={credential}
                onChangeText={setCredential}
                editable={!busy}
                style={styles.choice}
              />
              <Pressable
                accessibilityRole="button"
                disabled={busy || !hasCredential}
                style={[styles.button, (busy || !hasCredential) && styles.disabled]}
                onPress={() => void deleteAccount()}
              >
                <Text style={styles.buttonText}>Permanently delete account</Text>
              </Pressable>
              {factor === 'email_code' ? (
                <Pressable
                  accessibilityRole="button"
                  disabled={busy}
                  onPress={() => void startVerification()}
                >
                  <Text style={styles.link}>Send a new code</Text>
                </Pressable>
              ) : null}
            </>
          ) : (
            <Pressable
              accessibilityRole="button"
              disabled={busy || Boolean(preview && !ready)}
              style={[styles.button, (busy || Boolean(preview && !ready)) && styles.disabled]}
              onPress={() => (preview ? void startVerification() : reloadPreview())}
            >
              <Text style={styles.buttonText}>
                {busy ? 'Please wait' : preview ? 'Verify your identity' : 'Load deletion details'}
              </Text>
            </Pressable>
          )}
          <Pressable
            accessibilityRole="link"
            onPress={() =>
              void Linking.openURL(KAESU_ACCOUNT_DELETION_URL).catch(() =>
                setError('Could not open the deletion page. Try again.'),
              )
            }
          >
            <Text style={styles.link}>Request deletion on the web</Text>
          </Pressable>
        </>
      )}
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.md },
  title: { color: colors.ink, fontSize: fontSize.title, fontWeight: '700' },
  heading: { color: colors.ink, fontSize: fontSize.heading, fontWeight: '700' },
  body: { color: colors.ink, fontSize: fontSize.body },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.card,
    padding: spacing.md,
    gap: spacing.sm,
  },
  choice: {
    color: colors.ink,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.chip,
    padding: spacing.md,
  },
  selected: { borderColor: colors.accent, backgroundColor: colors.surface },
  button: {
    backgroundColor: colors.danger,
    borderRadius: radius.chip,
    padding: spacing.md,
    alignItems: 'center',
  },
  buttonText: { color: colors.card, fontSize: fontSize.body, fontWeight: '700' },
  disabled: { opacity: 0.5 },
  link: {
    color: colors.owedToYou,
    fontSize: fontSize.body,
    fontWeight: '700',
    paddingVertical: spacing.sm,
  },
  error: { color: colors.danger, fontSize: fontSize.body },
});
