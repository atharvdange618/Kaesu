import { describe, expect, it, vi } from 'vitest';

import type { RecurringTemplate } from '../api';
import { draftStorageKey } from '../drafts';
import { acceptInviteAndRefresh } from '../ledger-actions';
import { setTemplatePaused } from '../recurring-state';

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

  it('keeps payments for two expenses separate from a ledger-wide payment', () => {
    const ids = ['ledger-a', 'user_a', 'user_b'];
    const keys = [
      draftStorageKey('user_a', 'settlement', ...ids),
      draftStorageKey('user_a', 'settlement', ...ids, 'expense-a'),
      draftStorageKey('user_a', 'settlement', ...ids, 'expense-b'),
    ];

    expect(new Set(keys).size).toBe(3);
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
