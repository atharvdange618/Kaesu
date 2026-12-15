import type { useRouter, Href } from 'expo-router';

type AppRouter = ReturnType<typeof useRouter>;

/**
 * Return to the tab shell's Home tab. A href to the (tabs) index does not
 * match from stack screens (verified on device), so pop the stack to its
 * initial screen, which is the tab shell, instead. When already at the
 * root, dismissAll is a no-op, so navigate to the shell as a fallback.
 */
export function goHome(router: AppRouter): void {
  router.dismissAll();
  router.navigate('/(tabs)' as Href);
}
