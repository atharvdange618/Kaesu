import { ClerkProvider } from '@clerk/expo';
import { tokenCache } from '@clerk/expo/token-cache';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import { PushNotifications } from '@/components/PushNotifications';
import { colors, fontSize, radius, spacing } from '@/constants/theme';
import { LedgerDataProvider } from '@/lib/ledger-data';

const envPublishableKey = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY;

if (!envPublishableKey) {
  throw new Error('Missing EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY. Set it in .env (see .env.example).');
}

const publishableKey: string = envPublishableKey;

export function ErrorBoundary({ error, retry }: { error: Error; retry: () => void }) {
  return (
    <View style={styles.errorScreen}>
      <Text style={styles.errorTitle}>Something broke in Kaesu</Text>
      <Text style={styles.errorMessage}>{error.message}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Try again"
        onPress={retry}
        style={({ pressed }) => [styles.errorButton, pressed && styles.errorPressed]}
      >
        <Text style={styles.errorButtonText}>Try again</Text>
      </Pressable>
    </View>
  );
}

export default function RootLayout() {
  return (
    <ClerkProvider publishableKey={publishableKey} tokenCache={tokenCache}>
      <SafeAreaProvider>
        <SafeAreaView edges={['top', 'left', 'right']} style={[styles.root, styles.safeArea]}>
          <KeyboardAvoidingView
            style={styles.root}
            behavior={Platform.OS === 'android' ? 'height' : 'padding'}
          >
            <StatusBar style="dark" />
            <LedgerDataProvider>
              <PushNotifications />
              <Stack
                screenOptions={{
                  headerShown: false,
                  contentStyle: { backgroundColor: colors.background },
                }}
              />
            </LedgerDataProvider>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </SafeAreaProvider>
    </ClerkProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  safeArea: {
    backgroundColor: colors.background,
  },
  errorScreen: {
    alignItems: 'center',
    backgroundColor: colors.background,
    flex: 1,
    gap: spacing.md,
    justifyContent: 'center',
    padding: spacing.lg,
  },
  errorTitle: {
    color: colors.ink,
    fontSize: fontSize.title,
    fontWeight: '700',
    textAlign: 'center',
  },
  errorMessage: {
    color: colors.inkMuted,
    fontSize: fontSize.body,
    textAlign: 'center',
  },
  errorButton: {
    alignItems: 'center',
    backgroundColor: colors.accent,
    borderRadius: radius.card,
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: spacing.lg,
  },
  errorButtonText: {
    color: colors.card,
    fontSize: fontSize.body,
    fontWeight: '700',
  },
  errorPressed: {
    opacity: 0.85,
  },
});
