import { isClerkAPIResponseError, useAuth, useSignIn, useSignUp, useSSO } from '@clerk/expo';
import { Redirect, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { KAESU_WEBSITE_LABEL, KAESU_WEBSITE_URL } from '@/constants/links';
import { colors, fontSize, radius, spacing } from '@/constants/theme';
import { goHome } from '@/lib/navigation';

type Step = 'email' | 'code';
type CodeMode = 'sign-in' | 'sign-up';

function clerkErrorMessage(error: unknown): string {
  if (isClerkAPIResponseError(error)) {
    const first = error.errors[0];
    return first?.longMessage ?? first?.message ?? 'Something went wrong. Try again.';
  }
  return 'Something went wrong. Try again.';
}

function isIdentifierNotFound(error: unknown): boolean {
  return isClerkAPIResponseError(error) && error.errors[0]?.code === 'form_identifier_not_found';
}

export default function SignIn() {
  const router = useRouter();
  const { redirect } = useLocalSearchParams<{ redirect?: string }>();
  const afterAuthPath =
    typeof redirect === 'string' &&
    (redirect === '/join' ||
      redirect.startsWith('/join/') ||
      redirect.startsWith('/expenses/new') ||
      redirect.startsWith('/settlements/new'))
      ? redirect
      : '/(tabs)/index';
  const { isLoaded, isSignedIn } = useAuth();
  const { startSSOFlow } = useSSO();
  const { signIn, fetchStatus: signInStatus } = useSignIn();
  const { signUp, fetchStatus: signUpStatus } = useSignUp();

  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<Step>('email');
  const [codeMode, setCodeMode] = useState<CodeMode>('sign-in');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [googleBusy, setGoogleBusy] = useState(false);

  const busy = googleBusy || signInStatus === 'fetching' || signUpStatus === 'fetching';

  // A Redirect to the tab index does not match from this stack screen, so
  // signed-in users heading home pop back to the tab shell instead.
  useEffect(() => {
    if (isLoaded && isSignedIn && afterAuthPath.startsWith('/(tabs)')) {
      goHome(router);
    }
  }, [isLoaded, isSignedIn, afterAuthPath, router]);

  if (!isLoaded) {
    return (
      <View style={[styles.screen, styles.centered]}>
        <ActivityIndicator accessibilityLabel="Loading Kaesu" color={colors.accent} />
        <Text style={styles.muted}>Loading Kaesu…</Text>
      </View>
    );
  }

  if (isSignedIn && afterAuthPath.startsWith('/(tabs)')) {
    return (
      <View style={[styles.screen, styles.centered]}>
        <ActivityIndicator accessibilityLabel="Loading Kaesu" color={colors.accent} />
        <Text style={styles.muted}>Loading Kaesu…</Text>
      </View>
    );
  }

  if (isSignedIn) {
    return <Redirect href={afterAuthPath as Href} />;
  }

  const navigateAfterAuth = ({ decorateUrl }: { decorateUrl: (url: string) => string }): void => {
    const url = decorateUrl(afterAuthPath);
    if (url.startsWith('http')) {
      window.location.href = url;
    } else if (url.startsWith('/(tabs)')) {
      goHome(router);
    } else {
      router.replace(url as Href);
    }
  };

  const handleGoogle = async (): Promise<void> => {
    setErrorMessage(null);
    setGoogleBusy(true);
    try {
      const {
        createdSessionId,
        setActive,
        signIn: ssoSignIn,
        signUp: ssoSignUp,
      } = await startSSOFlow({ strategy: 'oauth_google' });
      if (createdSessionId && setActive) {
        await setActive({ session: createdSessionId });
        goHome(router);
      } else if (ssoSignIn?.status === 'needs_second_factor') {
        setErrorMessage('Google sign-in needs a second verification step. Use email code below.');
      } else if (ssoSignUp?.status === 'missing_requirements') {
        setErrorMessage('Google sign-in needs a little more info. Use email code below.');
      }
      // Otherwise the user cancelled the browser flow; stay quiet.
    } catch (error) {
      console.error('Google sign-in failed', error);
      setErrorMessage('Google sign-in failed. Try again, or use email code below.');
    } finally {
      setGoogleBusy(false);
    }
  };

  const switchToSignUpCode = async (address: string): Promise<boolean> => {
    const { error } = await signUp.create({ emailAddress: address });
    if (error) {
      setErrorMessage(clerkErrorMessage(error));
      return false;
    }
    const { error: sendError } = await signUp.verifications.sendEmailCode();
    if (sendError) {
      setErrorMessage(clerkErrorMessage(sendError));
      return false;
    }
    setCodeMode('sign-up');
    return true;
  };

  const handleSendCode = async (): Promise<void> => {
    const address = email.trim();
    if (!address) {
      setErrorMessage('Enter your email address first.');
      return;
    }
    setErrorMessage(null);
    const { error } = await signIn.emailCode.sendCode({ emailAddress: address });
    if (error) {
      if (isIdentifierNotFound(error)) {
        const switched = await switchToSignUpCode(address);
        if (switched) {
          setStep('code');
        }
        return;
      }
      setErrorMessage(clerkErrorMessage(error));
      return;
    }
    setCodeMode('sign-in');
    setStep('code');
  };

  const handleResendCode = async (): Promise<void> => {
    setErrorMessage(null);
    if (codeMode === 'sign-in') {
      const { error } = await signIn.emailCode.sendCode();
      if (error) {
        setErrorMessage(clerkErrorMessage(error));
      }
    } else {
      const { error } = await signUp.verifications.sendEmailCode();
      if (error) {
        setErrorMessage(clerkErrorMessage(error));
      }
    }
  };

  const handleVerifyCode = async (): Promise<void> => {
    const trimmedCode = code.trim();
    if (!trimmedCode) {
      setErrorMessage('Enter the code from your email.');
      return;
    }
    setErrorMessage(null);

    if (codeMode === 'sign-in') {
      const { error } = await signIn.emailCode.verifyCode({ code: trimmedCode });
      if (error) {
        setErrorMessage(clerkErrorMessage(error));
        return;
      }
      if (signIn.status === 'complete') {
        const { error: finalizeError } = await signIn.finalize({ navigate: navigateAfterAuth });
        if (finalizeError) {
          setErrorMessage(clerkErrorMessage(finalizeError));
        }
      } else {
        setErrorMessage('That code did not finish sign-in. Request a new code and try again.');
      }
      return;
    }

    const { error } = await signUp.verifications.verifyEmailCode({ code: trimmedCode });
    if (error) {
      setErrorMessage(clerkErrorMessage(error));
      return;
    }
    if (signUp.status === 'complete') {
      const { error: finalizeError } = await signUp.finalize({ navigate: navigateAfterAuth });
      if (finalizeError) {
        setErrorMessage(clerkErrorMessage(finalizeError));
      }
    } else {
      setErrorMessage('That code did not finish sign-up. Request a new code and try again.');
    }
  };

  const handleUseDifferentEmail = async (): Promise<void> => {
    await signIn.reset();
    await signUp.reset();
    setCode('');
    setErrorMessage(null);
    setStep('email');
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <Text style={styles.title}>Kaesu</Text>
        <Text style={styles.subtitle}>
          One shared ledger for your home. Sign in to see who owes whom.
        </Text>
      </View>

      <View nativeID="clerk-captcha" />

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Continue with Google"
        disabled={busy}
        onPress={() => void handleGoogle()}
        style={({ pressed }) => [
          styles.googleButton,
          pressed && styles.buttonPressed,
          busy && styles.buttonBusy,
        ]}
      >
        <Text style={styles.googleButtonText}>
          {googleBusy ? 'Opening Google…' : 'Continue with Google'}
        </Text>
      </Pressable>

      <Text style={styles.divider}>or use email code</Text>

      {step === 'email' ? (
        <View style={styles.form}>
          <Text style={styles.fieldLabel}>Email address</Text>
          <TextInput
            accessibilityLabel="Email address"
            autoCapitalize="none"
            autoComplete="email"
            editable={!busy}
            keyboardType="email-address"
            onChangeText={setEmail}
            placeholder="you@example.com"
            placeholderTextColor={colors.inkMuted}
            style={styles.input}
            textContentType="emailAddress"
            value={email}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Email me a code"
            disabled={busy}
            onPress={() => void handleSendCode()}
            style={({ pressed }) => [
              styles.primaryButton,
              pressed && styles.buttonPressed,
              busy && styles.buttonBusy,
            ]}
          >
            <Text style={styles.primaryButtonText}>{busy ? 'Sending…' : 'Email me a code'}</Text>
          </Pressable>
          <Text style={styles.muted}>New here? The same code creates your account.</Text>
        </View>
      ) : (
        <View style={styles.form}>
          <Text style={styles.fieldLabel}>Code sent to {email.trim()}</Text>
          <TextInput
            accessibilityLabel="Email verification code"
            autoComplete="sms-otp"
            editable={!busy}
            keyboardType="number-pad"
            onChangeText={setCode}
            placeholder="123456"
            placeholderTextColor={colors.inkMuted}
            style={styles.input}
            textContentType="oneTimeCode"
            value={code}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Verify code and sign in"
            disabled={busy}
            onPress={() => void handleVerifyCode()}
            style={({ pressed }) => [
              styles.primaryButton,
              pressed && styles.buttonPressed,
              busy && styles.buttonBusy,
            ]}
          >
            <Text style={styles.primaryButtonText}>
              {busy ? 'Checking…' : 'Verify and sign in'}
            </Text>
          </Pressable>
          <View style={styles.linkRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Resend code"
              disabled={busy}
              hitSlop={8}
              onPress={() => void handleResendCode()}
              style={styles.linkButton}
            >
              <Text style={styles.linkText}>Resend code</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Use a different email"
              disabled={busy}
              hitSlop={8}
              onPress={() => void handleUseDifferentEmail()}
              style={styles.linkButton}
            >
              <Text style={styles.linkText}>Use a different email</Text>
            </Pressable>
          </View>
        </View>
      )}

      {errorMessage ? (
        <Text accessibilityRole="alert" style={styles.errorText}>
          {errorMessage}
        </Text>
      ) : null}

      <Pressable
        accessibilityRole="link"
        accessibilityLabel="Open the Kaesu website"
        hitSlop={8}
        onPress={() =>
          void Linking.openURL(KAESU_WEBSITE_URL).catch((error: unknown) => {
            console.error('Opening the Kaesu website failed', error);
          })
        }
        style={styles.footerLink}
      >
        <Text style={styles.footerText}>Learn more at {KAESU_WEBSITE_LABEL}</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  centered: {
    alignItems: 'center',
    gap: spacing.md,
    justifyContent: 'center',
  },
  content: {
    padding: spacing.md,
    gap: spacing.lg,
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
  muted: {
    color: colors.inkMuted,
    fontSize: fontSize.body,
  },
  googleButton: {
    alignItems: 'center',
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderRadius: radius.card,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: spacing.md,
  },
  googleButtonText: {
    color: colors.ink,
    fontSize: fontSize.body,
    fontWeight: '600',
  },
  divider: {
    color: colors.inkMuted,
    fontSize: fontSize.caption,
    fontWeight: '600',
    letterSpacing: 1,
    textAlign: 'center',
    textTransform: 'uppercase',
  },
  form: {
    gap: spacing.sm,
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
  buttonPressed: {
    opacity: 0.85,
  },
  buttonBusy: {
    opacity: 0.6,
  },
  linkRow: {
    flexDirection: 'row',
    gap: spacing.lg,
  },
  linkButton: {
    justifyContent: 'center',
    minHeight: 44,
  },
  linkText: {
    color: colors.accent,
    fontSize: fontSize.body,
    fontWeight: '600',
  },
  footerLink: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
  },
  footerText: {
    color: colors.accent,
    fontSize: fontSize.caption,
    fontWeight: '600',
  },
  errorText: {
    color: colors.youOwe,
    fontSize: fontSize.body,
    fontWeight: '600',
  },
});
