import { isClerkAPIResponseError, useAuth, useClerk, useUser } from '@clerk/expo';
import * as SecureStore from 'expo-secure-store';
import { Redirect, router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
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

import { Avatar } from '@/components/Avatar';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { LoadingScreen } from '@/components/LoadingScreen';
import { KAESU_PRIVACY_URL, KAESU_WEBSITE_LABEL, KAESU_WEBSITE_URL } from '@/constants/links';
import { colors, fontSize, radius, spacing } from '@/constants/theme';
import { createApiClient, resolveApiBaseUrl } from '@/lib/api';
import { ledgerErrorMessage, useLedgerData } from '@/lib/ledger-data';
import { PUSH_TOKEN_KEY } from '@/lib/push';
import { splitFullName } from '@/lib/validation';

const apiBaseUrl = resolveApiBaseUrl(process.env.EXPO_PUBLIC_API_URL, Platform.OS);

function clerkNameErrorMessage(error: unknown): string {
  if (isClerkAPIResponseError(error)) {
    const first = error.errors[0];
    return first?.longMessage ?? first?.message ?? 'Could not update your name. Try again.';
  }
  return 'Could not update your name. Try again.';
}

export default function ProfileScreen() {
  const { isLoaded, isSignedIn, getToken } = useAuth();
  const { user } = useUser();
  const { signOut } = useClerk();
  const data = useLedgerData();

  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [nameBusy, setNameBusy] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);

  const [editingUpi, setEditingUpi] = useState(false);
  const [upiDraft, setUpiDraft] = useState('');
  const [upiBusy, setUpiBusy] = useState(false);
  const [upiError, setUpiError] = useState<string | null>(null);
  const [savedUpiId, setSavedUpiId] = useState<string | null>(null);

  const refreshData = data.refresh;
  useFocusEffect(
    useCallback(() => {
      refreshData();
    }, [refreshData]),
  );

  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const [confirmSignOutOpen, setConfirmSignOutOpen] = useState(false);
  const [privacyLinkError, setPrivacyLinkError] = useState(false);

  if (!isLoaded) {
    return (
      <LoadingScreen
        title="Getting your account ready"
        description="Checking your sign-in before opening your profile."
        tip="Your name appears on shared expenses and settlements."
      />
    );
  }

  if (!isSignedIn) {
    return <Redirect href="/sign-in" />;
  }

  const displayName =
    user?.fullName ??
    [user?.firstName, user?.lastName].filter(Boolean).join(' ') ??
    user?.primaryEmailAddress?.emailAddress ??
    'You';
  const email =
    user?.primaryEmailAddress?.emailAddress ?? user?.emailAddresses[0]?.emailAddress ?? '';

  const loaderUpiId = data.state.kind === 'ready' ? data.state.data.syncedUser.upiId : null;
  const displayUpiId = savedUpiId ?? loaderUpiId;

  const ledgersValue =
    data.state.kind === 'ready'
      ? data.state.data.ledgers.length > 0
        ? data.state.data.ledgers.map((ledger) => ledger.name).join(' · ')
        : 'No ledgers yet'
      : data.state.kind === 'no-ledger'
        ? 'No ledgers yet'
        : 'Loading…';
  const ledgersMeta =
    data.state.kind === 'ready'
      ? `${data.state.data.ledgers.length} ${data.state.data.ledgers.length === 1 ? 'ledger' : 'ledgers'} · switch from the Home drawer`
      : null;

  const handleEditName = (): void => {
    setNameDraft(displayName);
    setNameError(null);
    setEditingName(true);
  };

  const handleSaveName = async (): Promise<void> => {
    const parts = splitFullName(nameDraft);
    if (!parts) {
      setNameError('Enter your name first.');
      return;
    }
    if (!user) {
      return;
    }
    setNameError(null);
    setNameBusy(true);
    try {
      await user.update({ firstName: parts.firstName, lastName: parts.lastName });
      data.forceRefresh();
      setEditingName(false);
    } catch (error) {
      console.error('Updating name failed', error);
      setNameError(clerkNameErrorMessage(error));
    } finally {
      setNameBusy(false);
    }
  };

  const handleEditUpi = (): void => {
    setUpiDraft(displayUpiId ?? '');
    setUpiError(null);
    setEditingUpi(true);
  };

  const handleSaveUpi = async (): Promise<void> => {
    const value = upiDraft.trim();
    if (!value) {
      setUpiError('Type your UPI ID first, like name@okbank.');
      return;
    }
    setUpiError(null);
    setUpiBusy(true);
    try {
      const client = createApiClient({ baseUrl: apiBaseUrl, getToken });
      const saved = await client.setMyUpiId(value);
      setSavedUpiId(saved.upiId);
      data.forceRefresh();
      setEditingUpi(false);
    } catch (error) {
      console.error('Saving UPI ID failed', error);
      setUpiError(ledgerErrorMessage(error));
    } finally {
      setUpiBusy(false);
    }
  };

  const handleSignOut = async (): Promise<void> => {
    setSignOutError(null);
    setSigningOut(true);
    try {
      // Drop this device's push token first so a signed-out phone stops
      // receiving reminders. Best effort: a leftover row is overwritten by
      // the next sign-in on this device (the token is the primary key).
      try {
        const storedToken = await SecureStore.getItemAsync(PUSH_TOKEN_KEY);
        if (storedToken) {
          const client = createApiClient({ baseUrl: apiBaseUrl, getToken });
          await client.unregisterPushToken(storedToken);
          await SecureStore.deleteItemAsync(PUSH_TOKEN_KEY);
        }
      } catch (error) {
        console.error('Push token unregistration failed', error);
      }
      await signOut();
    } catch (error) {
      console.error('Sign out failed', error);
      setSignOutError('Could not sign out. Try again.');
      setSigningOut(false);
    }
  };

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>Profile</Text>

        <View style={styles.card}>
          <View style={styles.identity}>
            <Avatar name={displayName} size={56} tint="me" />
            <View style={styles.grow}>
              <Text style={styles.identityName}>{displayName}</Text>
              <Text ellipsizeMode="middle" numberOfLines={1} style={styles.meta}>
                {email}
              </Text>
            </View>
          </View>
        </View>

        {data.state.kind === 'error' ? (
          <View style={[styles.card, styles.bannerRow]}>
            <Text accessibilityRole="alert" style={[styles.cardText, styles.errorText]}>
              {data.state.message}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Retry loading your details"
              hitSlop={8}
              onPress={data.retry}
              style={styles.linkButton}
            >
              <Text style={styles.linkText}>Try again</Text>
            </Pressable>
          </View>
        ) : null}

        <Text style={[styles.caption, styles.sectionLabel]}>Personal details</Text>
        <View style={[styles.card, styles.sectionCard]}>
          <View style={[styles.row, styles.firstRow]}>
            <View style={styles.grow}>
              <Text style={styles.caption}>Full name</Text>
              {editingName ? (
                <TextInput
                  accessibilityLabel="Full name"
                  autoCapitalize="words"
                  editable={!nameBusy}
                  onChangeText={setNameDraft}
                  placeholder="Your name"
                  placeholderTextColor={colors.inkMuted}
                  style={styles.input}
                  value={nameDraft}
                />
              ) : (
                <Text style={styles.rowValue}>{displayName}</Text>
              )}
              {nameError ? (
                <Text accessibilityRole="alert" style={styles.errorText}>
                  {nameError}
                </Text>
              ) : null}
              {editingName ? (
                <View style={styles.editActions}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Cancel editing name"
                    disabled={nameBusy}
                    onPress={() => setEditingName(false)}
                    style={({ pressed }) => [
                      styles.editButton,
                      styles.editCancelButton,
                      pressed && styles.pressed,
                      nameBusy && styles.busyButton,
                    ]}
                  >
                    <Text style={styles.editCancelText}>Cancel</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Save name"
                    disabled={nameBusy}
                    onPress={() => void handleSaveName()}
                    style={({ pressed }) => [
                      styles.editButton,
                      styles.editSaveButton,
                      pressed && styles.pressed,
                      nameBusy && styles.busyButton,
                    ]}
                  >
                    <Text style={styles.editSaveText}>{nameBusy ? 'Saving…' : 'Save'}</Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
            {!editingName ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Edit name"
                hitSlop={8}
                onPress={handleEditName}
                style={styles.rowActionButton}
              >
                <Text style={styles.rowActionText}>Edit</Text>
              </Pressable>
            ) : null}
          </View>

          <View style={[styles.row, styles.lastRow]}>
            <View style={styles.grow}>
              <Text style={styles.caption}>UPI ID</Text>
              {editingUpi ? (
                <TextInput
                  accessibilityLabel="Your UPI ID"
                  autoCapitalize="none"
                  autoCorrect={false}
                  editable={!upiBusy}
                  onChangeText={setUpiDraft}
                  placeholder="name@okbank"
                  placeholderTextColor={colors.inkMuted}
                  style={styles.input}
                  value={upiDraft}
                />
              ) : (
                <Text style={styles.rowValue}>{displayUpiId ?? 'Not set'}</Text>
              )}
              <Text style={styles.meta}>Used by older versions of Kaesu</Text>
              {upiError ? (
                <Text accessibilityRole="alert" style={styles.errorText}>
                  {upiError}
                </Text>
              ) : null}
              {editingUpi ? (
                <View style={styles.editActions}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Cancel editing UPI ID"
                    disabled={upiBusy}
                    onPress={() => setEditingUpi(false)}
                    style={({ pressed }) => [
                      styles.editButton,
                      styles.editCancelButton,
                      pressed && styles.pressed,
                      upiBusy && styles.busyButton,
                    ]}
                  >
                    <Text style={styles.editCancelText}>Cancel</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Save UPI ID"
                    disabled={upiBusy}
                    onPress={() => void handleSaveUpi()}
                    style={({ pressed }) => [
                      styles.editButton,
                      styles.editSaveButton,
                      pressed && styles.pressed,
                      upiBusy && styles.busyButton,
                    ]}
                  >
                    <Text style={styles.editSaveText}>{upiBusy ? 'Saving…' : 'Save'}</Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
            {!editingUpi ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Change UPI ID"
                hitSlop={8}
                onPress={handleEditUpi}
                style={styles.rowActionButton}
              >
                <Text style={styles.rowActionText}>Change</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
        <Text style={[styles.caption, styles.sectionLabel]}>Account</Text>
        <View style={[styles.card, styles.sectionCard]}>
          <View style={[styles.row, styles.firstRow]}>
            <View style={styles.grow}>
              <Text style={styles.caption}>Ledgers joined</Text>
              <Text style={styles.rowValue}>{ledgersValue}</Text>
              {ledgersMeta ? <Text style={styles.meta}>{ledgersMeta}</Text> : null}
            </View>
          </View>

          <View style={styles.row}>
            <View style={styles.grow}>
              <Text style={styles.caption}>Email</Text>
              <Text style={styles.rowValue}>{email}</Text>
              <Text style={styles.meta}>Managed by your sign-in</Text>
            </View>
          </View>
          <View style={[styles.row, styles.lastRow]}>
            <View style={styles.grow}>
              <Text style={styles.rowValue}>Delete account</Text>
              <Text style={styles.meta}>
                Review what will be removed before deleting your account
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Review account deletion"
              hitSlop={8}
              onPress={() => router.push('/delete-account')}
              style={styles.rowActionButton}
            >
              <Text style={styles.rowActionText}>Open</Text>
            </Pressable>
          </View>
        </View>

        <Text style={[styles.caption, styles.sectionLabel]}>About Kaesu</Text>
        <View style={[styles.card, styles.sectionCard]}>
          <View style={[styles.row, styles.firstRow]}>
            <View style={styles.grow}>
              <Text style={styles.caption}>Website</Text>
              <Text style={styles.rowValue}>{KAESU_WEBSITE_LABEL}</Text>
              <Text style={styles.meta}>How Kaesu works and answers to common questions</Text>
            </View>
            <Pressable
              accessibilityRole="link"
              accessibilityLabel="Open the Kaesu website"
              hitSlop={8}
              onPress={() =>
                void Linking.openURL(KAESU_WEBSITE_URL).catch((error: unknown) => {
                  console.error('Opening the Kaesu website failed', error);
                })
              }
              style={styles.rowActionButton}
            >
              <Text style={styles.rowActionText}>Open</Text>
            </Pressable>
          </View>
          <View style={[styles.row, styles.lastRow]}>
            <View style={styles.grow}>
              <Text style={styles.rowValue}>Privacy policy</Text>
              <Text style={styles.meta}>What Kaesu collects and how it uses your data</Text>
            </View>
            <Pressable
              accessibilityRole="link"
              accessibilityLabel="Open Kaesu privacy policy"
              hitSlop={8}
              onPress={() =>
                void Linking.openURL(KAESU_PRIVACY_URL).catch(() => {
                  setPrivacyLinkError(true);
                })
              }
              style={styles.rowActionButton}
            >
              <Text style={styles.rowActionText}>Open</Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>

      <View style={styles.footBar}>
        {signOutError ? (
          <Text accessibilityRole="alert" style={[styles.errorText, styles.signOutError]}>
            {signOutError}
          </Text>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Sign out"
          disabled={signingOut}
          onPress={() => setConfirmSignOutOpen(true)}
          style={({ pressed }) => [
            styles.signOutButton,
            pressed && styles.pressed,
            signingOut && styles.busyButton,
          ]}
        >
          <Text style={styles.signOutButtonText}>{signingOut ? 'Signing out…' : 'Sign out'}</Text>
        </Pressable>
      </View>

      <ConfirmDialog
        visible={privacyLinkError}
        title="Could not open the privacy policy"
        message="Try again in a moment."
        confirmLabel="OK"
        cancelLabel={null}
        onConfirm={() => setPrivacyLinkError(false)}
        onCancel={() => setPrivacyLinkError(false)}
      />
      <ConfirmDialog
        cancelLabel="Cancel"
        confirmLabel="Sign out"
        destructive
        message="You will need to sign in again to use Kaesu on this device."
        onCancel={() => setConfirmSignOutOpen(false)}
        onConfirm={() => {
          setConfirmSignOutOpen(false);
          void handleSignOut();
        }}
        title="Sign out?"
        visible={confirmSignOutOpen}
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
    paddingBottom: spacing.lg,
  },
  title: {
    color: colors.ink,
    fontSize: fontSize.title,
    fontWeight: '700',
  },
  identity: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.md,
  },
  identityName: {
    color: colors.ink,
    fontSize: fontSize.heading,
    fontWeight: '700',
  },
  meta: {
    color: colors.inkMuted,
    fontSize: fontSize.caption,
    lineHeight: 17,
    marginTop: 2,
  },
  mutedText: {
    color: colors.inkMuted,
    fontSize: fontSize.body,
  },
  sectionLabel: {
    marginTop: spacing.lg,
  },
  sectionCard: {
    marginTop: spacing.sm,
  },
  row: {
    alignItems: 'flex-start',
    borderTopColor: colors.border,
    borderTopWidth: 1,
    flexDirection: 'row',
    gap: spacing.sm,
    paddingVertical: spacing.md,
  },
  firstRow: {
    borderTopWidth: 0,
    paddingTop: 0,
  },
  lastRow: {
    paddingBottom: 0,
  },
  grow: {
    flex: 1,
    minWidth: 0,
  },
  caption: {
    color: colors.inkMuted,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  rowValue: {
    color: colors.ink,
    fontSize: fontSize.body,
    fontWeight: '600',
    marginTop: 2,
  },
  rowActionButton: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.pill,
    justifyContent: 'center',
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: spacing.md,
  },
  rowActionText: {
    color: colors.accent,
    fontSize: 13,
    fontWeight: '700',
  },
  editActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  editButton: {
    alignItems: 'center',
    borderRadius: radius.card,
    flex: 1,
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: spacing.md,
  },
  editCancelButton: {
    backgroundColor: colors.surface,
  },
  editCancelText: {
    color: colors.ink,
    fontSize: fontSize.body,
    fontWeight: '700',
  },
  editSaveButton: {
    backgroundColor: colors.accent,
  },
  editSaveText: {
    color: colors.card,
    fontSize: fontSize.body,
    fontWeight: '700',
  },
  input: {
    backgroundColor: colors.background,
    borderColor: colors.border,
    borderRadius: radius.card,
    borderWidth: 1,
    color: colors.ink,
    fontSize: fontSize.body,
    marginTop: spacing.xs,
    minHeight: 48,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  errorText: {
    color: colors.youOwe,
    fontSize: fontSize.body,
    fontWeight: '600',
    marginTop: spacing.xs,
  },
  card: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderRadius: radius.card,
    borderWidth: 1,
    marginTop: spacing.md,
    padding: spacing.md,
  },
  cardText: {
    color: colors.ink,
    flexShrink: 1,
    fontSize: fontSize.body,
  },
  bannerRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.md,
    justifyContent: 'space-between',
  },
  linkButton: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: spacing.sm,
  },
  linkText: {
    color: colors.accent,
    fontSize: fontSize.body,
    fontWeight: '600',
  },
  footBar: {
    backgroundColor: colors.background,
    padding: spacing.md,
  },
  signOutError: {
    marginBottom: spacing.sm,
    marginTop: 0,
  },
  signOutButton: {
    alignItems: 'center',
    backgroundColor: colors.danger,
    borderRadius: radius.card,
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: spacing.md,
  },
  signOutButtonText: {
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
});
