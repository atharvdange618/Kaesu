import { ClerkProvider } from '@clerk/expo';
import { tokenCache } from '@clerk/expo/token-cache';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { KeyboardAvoidingView, Platform, StyleSheet } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import { PushNotifications } from '@/components/PushNotifications';
import { colors } from '@/constants/theme';
import { LedgerDataProvider } from '@/lib/ledger-data';

const envPublishableKey = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY;

if (!envPublishableKey) {
  throw new Error('Missing EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY. Set it in .env (see .env.example).');
}

const publishableKey: string = envPublishableKey;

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
});
