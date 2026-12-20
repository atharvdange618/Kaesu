import { describe, expect, it, vi } from 'vitest';

import type { RecurringTemplate } from '../api';
import { draftStorageKey } from '../drafts';
import { acceptInviteAndRefresh } from '../ledger-actions';
import { setTemplatePaused } from '../recurring-state';
import { prepareUpiPayment } from '../upi';

describe('draft isolation', () => {
  it('uses separate keys per account, ledger and settlement participants', () => {
    expect(draftStorageKey('user_a', 'expense', 'ledger-a')).not.toBe(
      draftStorageKey('user_b', 'expense', 'ledger-a'),
    );
    expect(draftStorageKey('user_a', 'settlement', 'ledger-a', 'user_a', 'user_b')).not.toBe(
      draftStorageKey('user_b', 'settlement', 'ledger-a', 'user_a', 'user_b'),
    );
    expect(draftStorageKey('user_a', 'expense', 'ledger-a')).not.toBe(
      draftStorageKey('user_a', 'expense', 'ledger-b'),
    );
    expect(draftStorageKey('', 'expense', 'ledger-a')).toBeNull();
  });
});

describe('recurring bill toggles', () => {
  it('rolls back one failed pause without undoing a different successful pause', () => {
    const base: RecurringTemplate = {
      id: 'rent',
      ledgerId: 'ledger',
      mode: 'fixed',
      dueDay: 1,
      amountPaise: 1000,
      splitMode: 'equal',
      paidById: 'a',
      paidByName: 'A',
      category: 'rent',
      note: '',
      paused: false,
      participantIds: ['a'],
      participants: [{ userId: 'a', sharePaise: 1000 }],
    };
    const electricity = { ...base, id: 'electricity' };
    const first = setTemplatePaused([base, electricity], 'rent', true);
    const second = setTemplatePaused(first, 'electricity', true);
    expect(setTemplatePaused(second, 'rent', false)).toEqual([
      base,
      { ...electricity, paused: true },
    ]);
  });
});

describe('UPI recipient freshness', () => {
  const member = { userId: 'payee', name: 'Payee', upiId: 'new@bank' };
  it('withholds the payment URL when the displayed destination changed', async () => {
    const getMembers = vi.fn(() => Promise.resolve([member]));
    await expect(prepareUpiPayment(getMembers, 'payee', 'old@bank', 2000, '')).resolves.toEqual({
      kind: 'changed',
      upiId: 'new@bank',
    });
    expect(getMembers).toHaveBeenCalledOnce();
    const result = await prepareUpiPayment(getMembers, 'payee', 'new@bank', 2000, '');
    expect(result.kind).toBe('ready');
    if (result.kind === 'ready')
      expect(new URL(result.url).searchParams.get('pa')).toBe('new@bank');
    await expect(
      prepareUpiPayment(() => Promise.resolve([]), 'payee', 'new@bank', 2000, ''),
    ).resolves.toEqual({ kind: 'changed', upiId: null });
  });
  it('withholds payment when fresh recipient data cannot be fetched', async () => {
    await expect(
      prepareUpiPayment(() => Promise.reject(new Error('Offline')), 'payee', 'old@bank', 2000, ''),
    ).rejects.toThrow('Offline');
  });
});

describe('accepting a ledger invite', () => {
  it('forces an immediate reload after success and preserves the cache on failure', async () => {
    const ledger = { id: 'ledger', name: 'House' };
    const acceptInvite = vi
      .fn()
      .mockResolvedValueOnce(ledger)
      .mockRejectedValueOnce(new Error('Expired'));
    const forceRefresh = vi.fn();
    await expect(
      acceptInviteAndRefresh({ acceptInvite }, 'code', 'key', forceRefresh),
    ).resolves.toEqual(ledger);
    expect(acceptInvite).toHaveBeenCalledWith('code', 'key');
    expect(forceRefresh).toHaveBeenCalledOnce();
    await expect(
      acceptInviteAndRefresh({ acceptInvite }, 'expired', 'second', forceRefresh),
    ).rejects.toThrow('Expired');
    expect(forceRefresh).toHaveBeenCalledOnce();
  });
});
