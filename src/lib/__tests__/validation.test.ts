import { describe, expect, it } from 'vitest';

import { splitFullName, validateLedgerName } from '../validation';

describe('splitFullName', () => {
  it('splits a multi-word name into first and last name', () => {
    expect(splitFullName('  Lucky  Sharma ')).toEqual({
      firstName: 'Lucky',
      lastName: 'Sharma',
    });
  });

  it('stores a single-word name with an empty last name instead of null', () => {
    expect(splitFullName('lucky')).toEqual({
      firstName: 'lucky',
      lastName: '',
    });
  });

  it('rejects an empty or whitespace-only name', () => {
    expect(splitFullName('')).toBeNull();
    expect(splitFullName('   ')).toBeNull();
  });
});

describe('validateLedgerName', () => {
  it('accepts a normal name and trims surrounding spaces', () => {
    expect(validateLedgerName(' Flat 402 ')).toBeNull();
  });

  it('asks for a name when empty', () => {
    expect(validateLedgerName('   ')).toBe('Give the ledger a name first.');
  });

  it('reports when the name is longer than 80 characters', () => {
    expect(validateLedgerName('a'.repeat(80))).toBeNull();
    expect(validateLedgerName('a'.repeat(81))).toBe(
      'Keep the ledger name to 80 characters or fewer.',
    );
  });
});
