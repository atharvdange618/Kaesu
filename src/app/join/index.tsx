import { useAuth } from '@clerk/expo';
import { Redirect, useRouter, type Href } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { colors, fontSize, radius, spacing } from '@/constants/theme';
import { LoadingScreen } from '@/components/LoadingScreen';
import { KaesuBrand } from '@/components/KaesuBrand';
import { goHome } from '@/lib/navigation';
import { parseInviteCode } from '../../../shared/invites';

export default function JoinWithCode() {
  const router = useRouter();
  const { isLoaded, isSignedIn } = useAuth();

  const [code, setCode] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (!isLoaded) {
    return (
      <LoadingScreen
        title="Checking your sign-in"
        description="Your invite will open as soon as your account is ready."
        tip="Joining a ledger adds it to your shared activity."
      />
    );
  }

  if (!isSignedIn) {
    return <Redirect href={{ pathname: '/sign-in', params: { redirect: '/join' } }} />;
  }

  const handleContinue = (): void => {
    const inviteCode = parseInviteCode(code);
    if (!inviteCode) {
      setErrorMessage('Enter a valid Kaesu invite link or code.');
      return;
    }
    setErrorMessage(null);
    router.push(`/join/${encodeURIComponent(inviteCode)}` as Href);
  };

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.header}>
        <KaesuBrand textStyle={styles.title} />
        <Text style={styles.subtitle}>Join a ledger someone invited you to.</Text>
      </View>

      <View style={styles.form}>
        <Text style={styles.fieldLabel}>Invite code</Text>
        <TextInput
          accessibilityLabel="Invite code"
          autoCapitalize="none"
          autoCorrect={false}
          onChangeText={setCode}
          placeholder="Paste an invite link or code"
          placeholderTextColor={colors.inkMuted}
          style={styles.input}
          value={code}
        />
        {errorMessage ? (
          <Text accessibilityRole="alert" style={styles.errorText}>
            {errorMessage}
          </Text>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Continue to join ledger"
          onPress={handleContinue}
          style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
        >
          <Text style={styles.primaryButtonText}>Continue</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back to your ledger"
          hitSlop={8}
          onPress={() => goHome(router)}
          style={styles.linkButton}
        >
          <Text style={styles.linkText}>Back to your ledger</Text>
        </Pressable>
      </View>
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
  form: {
    gap: spacing.md,
  },
  fieldLabel: {
    color: colors.ink,
    fontSize: fontSize.body,
    fontWeight: '600',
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
});
