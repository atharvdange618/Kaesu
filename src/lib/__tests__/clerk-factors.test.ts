import { describe, expect, it } from 'vitest';

import { preferredClerkFactor } from '../clerk-factors';

describe('preferredClerkFactor', () => {
  it('preserves email code when Clerk offers both methods', () => {
    expect(preferredClerkFactor([{ strategy: 'password' }, { strategy: 'email_code' }])).toBe(
      'email_code',
    );
  });

  it('selects password for a password-only reviewer', () => {
    expect(preferredClerkFactor([{ strategy: 'password' }])).toBe('password');
  });

  it('prefers password for deletion when Clerk also offers an email code', () => {
    expect(
      preferredClerkFactor([{ strategy: 'email_code' }, { strategy: 'password' }], 'password'),
    ).toBe('password');
    expect(preferredClerkFactor([{ strategy: 'email_code' }], 'password')).toBe('email_code');
  });

  it('requires a supported method before proceeding', () => {
    expect(preferredClerkFactor([{ strategy: 'phone_code' }])).toBeUndefined();
    expect(preferredClerkFactor(null)).toBeUndefined();
  });
});
