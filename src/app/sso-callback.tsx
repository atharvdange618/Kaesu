import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { colors, fontSize, spacing } from '@/constants/theme';

/**
 * Clerk's browser SSO returns here (the useSSO default redirect,
 * kaesu://sso-callback). ClerkProvider completes the auth session
 * automatically; this screen only needs to exist so Expo Router does
 * not show its Unmatched route screen while the session activates
 * and the auth guard redirects to the ledger home.
 */
export default function SSOCallback() {
  return (
    <View style={styles.screen}>
      <ActivityIndicator accessibilityLabel="Signing you in" color={colors.accent} />
      <Text style={styles.text}>Signing you in…</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    alignItems: 'center',
    backgroundColor: colors.background,
    flex: 1,
    gap: spacing.md,
    justifyContent: 'center',
    padding: spacing.md,
  },
  text: {
    color: colors.inkMuted,
    fontSize: fontSize.body,
  },
});
