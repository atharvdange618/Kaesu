import { isClerkAPIResponseError, useAuth, useSignIn, useSignUp, useSSO } from '@clerk/expo';
import { Image } from 'expo-image';
import { Redirect, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { useEffect, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { KAESU_WEBSITE_URL } from '@/constants/links';
import { colors, fontSize, radius, spacing } from '@/constants/theme';
import { LoadingScreen } from '@/components/LoadingScreen';
import { KaesuBrand } from '@/components/KaesuBrand';
import { preferredClerkFactor } from '@/lib/clerk-factors';
import { goHome, resolveAfterAuthPath } from '@/lib/navigation';

type Step = 'email' | 'code' | 'password';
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
  const insets = useSafeAreaInsets();
  const { redirect, deletionAccepted } = useLocalSearchParams<{
    redirect?: string;
    deletionAccepted?: string;
  }>();
  const afterAuthPath = resolveAfterAuthPath(redirect);
  const { isLoaded, isSignedIn } = useAuth();
  const { startSSOFlow } = useSSO();
  const { signIn, fetchStatus: signInStatus } = useSignIn();
  const { signUp, fetchStatus: signUpStatus } = useSignUp();

  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [step, setStep] = useState<Step>('email');
  const [codeMode, setCodeMode] = useState<CodeMode>('sign-in');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [touchedEmail, setTouchedEmail] = useState(false);
  const [touchedCode, setTouchedCode] = useState(false);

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
      <LoadingScreen
        title="Getting your account ready"
        description="Checking your sign-in before opening Kaesu."
        tip="Your shared expenses stay with your group across devices."
      />
    );
  }

  if (isSignedIn && afterAuthPath.startsWith('/(tabs)')) {
    return (
      <LoadingScreen
        title="Opening your ledger"
        description="Your account is ready. Taking you back to your group."
        tip="Your shared expenses stay with your group across devices."
      />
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
        if (afterAuthPath.startsWith('/(tabs)')) {
          goHome(router);
        } else {
          router.replace(afterAuthPath as Href);
        }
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

  const handleContinueWithEmail = async (): Promise<void> => {
    const address = email.trim();
    if (!address) {
      setErrorMessage('Enter your email address first.');
      return;
    }
    setErrorMessage(null);
    const { error } = await signIn.create({ identifier: address });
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
    const factor = preferredClerkFactor(signIn.supportedFirstFactors);
    if (factor === 'password') {
      setStep('password');
      return;
    }
    if (factor !== 'email_code') {
      setErrorMessage('Email sign-in is unavailable for this account.');
      return;
    }
    const { error: sendError } = await signIn.emailCode.sendCode();
    if (sendError) {
      setErrorMessage(clerkErrorMessage(sendError));
      return;
    }
    setCodeMode('sign-in');
    setStep('code');
  };

  const handlePassword = async (): Promise<void> => {
    if (!password) return;
    setErrorMessage(null);
    const { error } = await signIn.password({ password });
    setPassword('');
    if (error) {
      setErrorMessage(clerkErrorMessage(error));
      return;
    }
    if (signIn.status !== 'complete') {
      setErrorMessage('Clerk requires another verification step to finish signing in.');
      return;
    }
    const { error: finalizeError } = await signIn.finalize({ navigate: navigateAfterAuth });
    if (finalizeError) setErrorMessage(clerkErrorMessage(finalizeError));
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
    setPassword('');
    setErrorMessage(null);
    setStep('email');
  };

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing.md }]}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
    >
      <KaesuBrand style={styles.brand} />

      {step === 'email' ? (
        <View style={styles.welcome}>
          <View style={styles.hero}>
            <View style={styles.heroCircle} />
            <Text accessibilityRole="header" style={styles.heroTitle}>
              Shared expenses,{`\n`}made simple.
            </Text>
            <Text style={styles.heroDescription}>
              Split bills with your flatmates, track balances and settle up together.
            </Text>
            <View style={styles.preview}>
              <View style={styles.previewIcon}>
                <Text style={styles.previewIconText}>₹</Text>
              </View>
              <View style={styles.previewCopy}>
                <Text style={styles.previewTitle}>Groceries</Text>
                <Text style={styles.previewDetail}>Example split · 3 people</Text>
              </View>
              <View style={styles.previewAmount}>
                <Text style={styles.previewTitle}>₹400</Text>
                <Text style={styles.previewDetail}>each</Text>
              </View>
            </View>
          </View>
        </View>
      ) : (
        <View style={styles.verificationHeader}>
          <View style={styles.verificationIcon}>
            <Text style={styles.verificationIconText}>@</Text>
          </View>
          <Text accessibilityRole="header" style={styles.title}>
            {step === 'password' ? 'Enter your password' : 'Check your email'}
          </Text>
          <Text style={styles.subtitle}>
            {step === 'password'
              ? `Sign in to ${email.trim()}.`
              : `Enter the verification code we sent to ${email.trim()}.`}
          </Text>
        </View>
      )}

      <View nativeID="clerk-captcha" />

      <View style={styles.authPanel}>
        {step === 'email' ? (
          <>
            <View style={styles.formHeading}>
              <Text accessibilityRole="header" style={styles.title}>
                Get started
              </Text>
              <Text style={styles.subtitle}>Sign in or create an account in seconds.</Text>
            </View>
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
              <Image
                accessible={false}
                source={require<number>('../../assets/images/google-sign-in.png')}
                contentFit="contain"
                style={styles.googleLogo}
              />
              <Text style={styles.googleButtonText}>
                {googleBusy ? 'Opening Google…' : 'Continue with Google'}
              </Text>
            </Pressable>

            <View style={styles.dividerRow}>
              <View style={styles.dividerLine} />
              <Text style={styles.divider}>or continue with email</Text>
              <View style={styles.dividerLine} />
            </View>
          </>
        ) : null}

        {step === 'email' ? (
          <View style={styles.form}>
            <Text style={styles.fieldLabel}>Email address</Text>
            <TextInput
              accessibilityLabel="Email address"
              autoCapitalize="none"
              autoComplete="email"
              autoCorrect={false}
              editable={!busy}
              keyboardType="email-address"
              onBlur={() => setTouchedEmail(true)}
              onChangeText={setEmail}
              onSubmitEditing={() => {
                if (!busy) void handleContinueWithEmail();
              }}
              placeholder="you@example.com"
              placeholderTextColor={colors.inkMuted}
              style={styles.input}
              returnKeyType="go"
              textContentType="emailAddress"
              value={email}
            />
            {touchedEmail && !/^\S+@\S+\.\S+$/.test(email.trim()) ? (
              <Text accessibilityRole="alert" style={styles.errorText}>
                Enter a valid email address.
              </Text>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Continue with email"
              disabled={busy}
              onPress={() => void handleContinueWithEmail()}
              style={({ pressed }) => [
                styles.primaryButton,
                pressed && styles.buttonPressed,
                busy && styles.buttonBusy,
              ]}
            >
              <Text style={styles.primaryButtonText}>
                {busy ? 'Please wait…' : 'Continue with email'}
              </Text>
            </Pressable>
          </View>
        ) : step === 'password' ? (
          <View style={styles.form}>
            <Text style={styles.fieldLabel}>Password</Text>
            <TextInput
              accessibilityLabel="Password"
              autoComplete="current-password"
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry
              editable={!busy}
              onChangeText={setPassword}
              onSubmitEditing={() => {
                if (!busy) void handlePassword();
              }}
              textContentType="password"
              value={password}
              style={styles.input}
            />
            <Pressable
              accessibilityRole="button"
              disabled={busy || !password}
              onPress={() => void handlePassword()}
              style={[styles.primaryButton, (busy || !password) && styles.buttonBusy]}
            >
              <Text style={styles.primaryButtonText}>{busy ? 'Checking…' : 'Sign in'}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              onPress={() => void handleUseDifferentEmail()}
              style={styles.linkButton}
            >
              <Text style={styles.linkText}>Use a different email</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.form}>
            <Text style={styles.fieldLabel}>Verification code</Text>
            <TextInput
              accessibilityLabel="Email verification code"
              autoComplete="sms-otp"
              editable={!busy}
              keyboardType="number-pad"
              onBlur={() => setTouchedCode(true)}
              onChangeText={setCode}
              placeholder="123456"
              placeholderTextColor={colors.inkMuted}
              style={[styles.input, styles.codeInput]}
              onSubmitEditing={() => {
                if (!busy) void handleVerifyCode();
              }}
              textContentType="oneTimeCode"
              value={code}
            />
            {touchedCode && !code.trim() ? (
              <Text accessibilityRole="alert" style={styles.errorText}>
                Enter the code from your email.
              </Text>
            ) : null}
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
        style={styles.footerLink}
      >
        <Text style={styles.footerText}>About Kaesu</Text>
      </Pressable>
      <ConfirmDialog
        visible={deletionAccepted === '1'}
        title="Deletion request accepted"
        message="Kaesu is finishing the removal of your sign-in account."
        confirmLabel="OK"
        cancelLabel={null}
        onConfirm={() => router.setParams({ deletionAccepted: undefined })}
        onCancel={() => router.setParams({ deletionAccepted: undefined })}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    flexGrow: 1,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    gap: spacing.md,
  },
  brand: {
    marginBottom: spacing.xs,
  },
  welcome: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  hero: {
    backgroundColor: '#294431',
    borderRadius: 28,
    padding: spacing.lg,
    gap: spacing.md,
    overflow: 'hidden',
  },
  heroCircle: {
    position: 'absolute',
    width: 240,
    height: 240,
    borderRadius: 120,
    borderColor: '#FFFFFF14',
    borderWidth: 36,
    top: -104,
    right: -84,
  },
  heroTitle: {
    color: colors.background,
    fontSize: 34,
    lineHeight: 40,
    fontWeight: '700',
    letterSpacing: -1.4,
  },
  heroDescription: {
    color: colors.surface,
    fontSize: fontSize.body,
    lineHeight: 22,
  },
  preview: {
    backgroundColor: colors.background,
    borderRadius: radius.card,
    padding: spacing.md,
    marginTop: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  previewIcon: {
    height: 40,
    width: 40,
    borderRadius: radius.pill,
    backgroundColor: colors.butter,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewIconText: {
    color: colors.tagInkOnButter,
    fontWeight: '700',
    fontSize: fontSize.heading,
  },
  previewCopy: {
    flex: 1,
    gap: spacing.xs,
  },
  previewTitle: {
    color: colors.ink,
    fontWeight: '700',
    fontSize: fontSize.body,
  },
  previewDetail: {
    color: colors.inkMuted,
    fontSize: fontSize.caption,
  },
  previewAmount: {
    alignItems: 'flex-end',
    gap: spacing.xs,
  },
  verificationHeader: {
    flexGrow: 1,
    justifyContent: 'center',
    gap: spacing.sm,
  },
  verificationIcon: {
    width: 64,
    height: 64,
    borderRadius: 24,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.sm,
  },
  verificationIconText: {
    color: colors.owedToYou,
    fontSize: fontSize.amount,
    fontWeight: '700',
  },
  authPanel: {
    gap: spacing.md,
  },
  formHeading: {
    gap: spacing.xs,
  },
  title: {
    color: colors.ink,
    fontSize: fontSize.title,
    fontWeight: '700',
    letterSpacing: -0.7,
  },
  subtitle: {
    color: colors.inkMuted,
    fontSize: fontSize.body,
    lineHeight: 22,
  },
  googleButton: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm + 2,
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderRadius: radius.card,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 54,
    paddingHorizontal: spacing.md,
  },
  googleLogo: {
    width: 20,
    height: 20,
  },
  googleButtonText: {
    color: colors.ink,
    fontSize: fontSize.body,
    fontWeight: '600',
  },
  divider: {
    color: colors.inkMuted,
    fontSize: fontSize.caption,
    textAlign: 'center',
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  dividerLine: {
    height: 1,
    backgroundColor: colors.border,
    flex: 1,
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
    minHeight: 54,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  codeInput: {
    fontSize: fontSize.title,
    letterSpacing: 6,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
    minHeight: 64,
  },
  primaryButton: {
    alignItems: 'center',
    backgroundColor: '#294431',
    borderRadius: radius.card,
    justifyContent: 'center',
    minHeight: 54,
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
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: spacing.sm,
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
    color: colors.inkMuted,
    fontSize: fontSize.caption,
    fontWeight: '600',
  },
  errorText: {
    color: colors.youOwe,
    fontSize: fontSize.body,
    fontWeight: '600',
  },
});
