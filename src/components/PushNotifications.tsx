import { useAuth } from '@clerk/expo';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { useEffect, useRef } from 'react';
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
  const handledNotification = useRef<string | null>(null);

  // A due-today reminder carries ledger and template ids in its data
  // payload; the visible body stays generic (D-020).
  useEffect(() => {
    if (!isSignedIn) {
      return;
    }
    let cancelled = false;
    const openResponse = (response: Notifications.NotificationResponse): boolean => {
      const { identifier, content } = response.notification.request;
      const ledgerId = ledgerIdFromData(content.data);
      if (!ledgerId) {
        return false;
      }
      if (handledNotification.current === identifier) {
        return true;
      }
      handledNotification.current = identifier;
      selectLedger(ledgerId);
      goHome(router);
      return true;
    };
    const clearLastResponse = (): void => {
      void Notifications.clearLastNotificationResponseAsync().catch((error: unknown) => {
        console.error('Clearing the last notification response failed', error);
      });
    };
    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      if (openResponse(response)) {
        clearLastResponse();
      }
    });
    // A cold start from a notification delivers the tap before the listener
    // exists, so replay the last response once sign-in is ready.
    void Notifications.getLastNotificationResponseAsync()
      .then((response) => {
        if (cancelled || !response) {
          return;
        }
        if (openResponse(response)) {
          clearLastResponse();
        }
      })
      .catch((error: unknown) => {
        console.error('Reading the last notification response failed', error);
      });
    return () => {
      cancelled = true;
      subscription.remove();
    };
  }, [isSignedIn, router, selectLedger]);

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

      const client = createApiClient({ baseUrl: apiBaseUrl, getToken });
      // A new account may reach this effect before the ledger loader creates its user row.
      await client.syncUser();
      if (cancelled) {
        return;
      }
      await SecureStore.setItemAsync(PUSH_TOKEN_KEY, token);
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
