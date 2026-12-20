import { describe, expect, it } from 'vitest';

import { resolveAfterAuthPath } from '../navigation';

describe('resolveAfterAuthPath', () => {
  it.each(['/join', '/join/invite-code', '/expenses/new?ledgerId=1', '/settlements/new'])(
    'preserves the intended destination %s',
    (path) => {
      expect(resolveAfterAuthPath(path)).toBe(path);
    },
  );

  it.each([[undefined], [['/join']], ['https://example.com'], ['/members']])(
    'opens the ledger home for unsupported destination %s',
    (path) => {
      expect(resolveAfterAuthPath(path)).toBe('/(tabs)/index');
    },
  );
});
