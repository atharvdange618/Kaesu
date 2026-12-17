import { describe, expect, it } from 'vitest';

import { extractProjectId, ledgerIdFromData } from '@/lib/push';

describe('extractProjectId', () => {
  it('reads the project id out of the expo config extra', () => {
    expect(extractProjectId({ eas: { projectId: '219b81fb-f205-4522-9c13-f9160f775550' } })).toBe(
      '219b81fb-f205-4522-9c13-f9160f775550',
    );
  });

  it('returns null when the id is missing, empty, or the wrong shape', () => {
    expect(extractProjectId(undefined)).toBeNull();
    expect(extractProjectId(null)).toBeNull();
    expect(extractProjectId({})).toBeNull();
    expect(extractProjectId({ eas: {} })).toBeNull();
    expect(extractProjectId({ eas: { projectId: '' } })).toBeNull();
    expect(extractProjectId({ eas: { projectId: 42 } })).toBeNull();
    expect(extractProjectId('extra')).toBeNull();
  });
});

describe('ledgerIdFromData', () => {
  it('returns the ledger id carried in a notification payload', () => {
    expect(ledgerIdFromData({ kind: 'template_due', ledgerId: 'ledger-1' })).toBe('ledger-1');
  });

  it('returns null when there is no usable ledger id', () => {
    expect(ledgerIdFromData(undefined)).toBeNull();
    expect(ledgerIdFromData(null)).toBeNull();
    expect(ledgerIdFromData({})).toBeNull();
    expect(ledgerIdFromData({ ledgerId: '' })).toBeNull();
    expect(ledgerIdFromData({ ledgerId: 7 })).toBeNull();
    expect(ledgerIdFromData('data')).toBeNull();
  });
});
