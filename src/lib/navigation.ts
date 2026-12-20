import type { useRouter, Href } from 'expo-router';

type AppRouter = ReturnType<typeof useRouter>;

export function resolveAfterAuthPath(redirect: unknown): string {
  if (
    typeof redirect === 'string' &&
    (redirect === '/join' ||
      redirect.startsWith('/join/') ||
      redirect.startsWith('/expenses/new') ||
      redirect.startsWith('/settlements/new'))
  ) {
    return redirect;
  }

  return '/(tabs)/index';
}

/**
 * Return to the tab shell's Home tab. A href to the (tabs) index does not
 * match from stack screens (verified on device), so pop the stack to its
 * initial screen, which is the tab shell, instead. When already at the
 * root, dismissAll is a no-op, so navigate to the shell as a fallback.
 */
export function goHome(router: AppRouter): void {
  // dismissAll warns POP_TO_TOP when no stack entry sits above the tabs
  // (for example a push tap while the app is on the Profile tab).
  if (router.canDismiss()) {
    router.dismissAll();
  }
  // Generated route types list only '/(tabs)/index' etc., with no bare
  // '/(tabs)' path, but the group href is what resolves on device here.
  // oxlint-disable-next-line typescript/no-unnecessary-type-assertion
  router.navigate('/(tabs)' as Href);
}
