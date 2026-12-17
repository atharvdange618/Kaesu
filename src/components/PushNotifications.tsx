import { useAuth } from '@clerk/expo';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { useEffect } from 'react';
import { Platform } from 'react-native';

import { createApiClient, resolveApiBaseUrl } from '@/lib/api';
import { useLedgerData } from '@/lib/ledger-data';
import { goHome } from '@/lib/navigation';
import { extractProjectId, ledgerIdFromData, PUSH_TOKEN_KEY } from '@/lib/push';

const apiBaseUrl = resolveApiBaseUrl(process.env.EXPO_PUBLIC_API_URL, Platform.OS);

Notifications.setNotificationHandler({
  handleNotification: () =>
    Promise.resolve({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
});

/**
 * Owns everything push related (decision D-020): asks for permission once
 * after sign-in, registers the Expo push token with the server, and routes
 * a tapped reminder back to Home on the ledger it came from. Renders
 * nothing; mount it once inside LedgerDataProvider.
 */
export function PushNotifications() {
  const { getToken, isSignedIn } = useAuth();
  const { selectLedger } = useLedgerData();
  const router = useRouter();

  // A due-today reminder carries ledger and template ids in its data
  // payload; the visible body stays generic (D-020).
  useEffect(() => {
    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      const ledgerId = ledgerIdFromData(response.notification.request.content.data);
      if (ledgerId) {
        selectLedger(ledgerId);
        goHome(router);
      }
    });
    return () => subscription.remove();
  }, [router, selectLedger]);

  useEffect(() => {
    if (Platform.OS !== 'android') {
      return;
    }
    // The manifest gets a default channel from the config plugin, but the
    // sound and importance the user sees come from this runtime channel.
    void Notifications.setNotificationChannelAsync('default', {
      name: 'Default',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#5B7F43',
    }).catch((error: unknown) => {
      console.error('Creating the notification channel failed', error);
    });
  }, []);

  useEffect(() => {
    if (!isSignedIn) {
      return;
    }
    let cancelled = false;

    const register = async (): Promise<void> => {
      const current = await Notifications.getPermissionsAsync();
      let granted = current.granted;
      if (!granted && current.canAskAgain) {
        granted = (await Notifications.requestPermissionsAsync()).granted;
      }
      if (!granted || cancelled) {
        return;
      }

      const projectId = extractProjectId(Constants.expoConfig?.extra);
      if (!projectId) {
        console.error('Push registration skipped: no EAS project id in app config.');
        return;
      }
      const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
      if (cancelled) {
        return;
      }

      await SecureStore.setItemAsync(PUSH_TOKEN_KEY, token);
      const client = createApiClient({ baseUrl: apiBaseUrl, getToken });
      await client.registerPushToken(token);
    };

    void register().catch((error: unknown) => {
      // Registration runs on every launch, so a failure here costs one
      // missed reminder at most; the next launch retries.
      console.error('Push token registration failed', error);
    });

    return () => {
      cancelled = true;
    };
  }, [getToken, isSignedIn]);

  return null;
}
