import { describe, expect, it } from 'vitest';

import { formatPaise } from '@/lib/format';

describe('formatPaise', () => {
  it('shows whole rupees without paise', () => {
    expect(formatPaise(100000)).toBe('₹1,000');
    expect(formatPaise(500)).toBe('₹5');
  });

  it('keeps paise visible when the amount is not a whole rupee', () => {
    expect(formatPaise(100050)).toBe('₹1,000.50');
    expect(formatPaise(24975)).toBe('₹249.75');
  });

  it('formats the absolute value, leaving sign to the caller', () => {
    expect(formatPaise(-250000)).toBe('₹2,500');
  });

  it('groups in the Indian system', () => {
    expect(formatPaise(1404625)).toBe('₹14,046.25');
    expect(formatPaise(2400000)).toBe('₹24,000');
  });
});
