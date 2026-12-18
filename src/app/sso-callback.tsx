import { LoadingScreen } from '@/components/LoadingScreen';

/**
 * Clerk's browser SSO returns here (the useSSO default redirect,
 * kaesu://sso-callback). ClerkProvider completes the auth session
 * automatically; this screen only needs to exist so Expo Router does
 * not show its Unmatched route screen while the session activates
 * and the auth guard redirects to the ledger home.
 */
export default function SSOCallback() {
  return (
    <LoadingScreen
      title="Finishing your sign-in"
      description="Confirming your account before opening Kaesu."
      tip="Your shared expenses stay with your group across devices."
    />
  );
}
