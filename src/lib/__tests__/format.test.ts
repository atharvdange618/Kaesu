import { describe, expect, it } from 'vitest';

import {
  formatDateLabel,
  formatDayMonth,
  formatMonthName,
  formatPaise,
  kolkataDayOfMonth,
  paiseToRupeeText,
  parseAmountToPaise,
  toDateString,
} from '@/lib/format';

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

describe('parseAmountToPaise', () => {
  it('parses whole rupees and paise without floats', () => {
    expect(parseAmountToPaise('1200')).toBe(120000);
    expect(parseAmountToPaise('1200.5')).toBe(120050);
    expect(parseAmountToPaise('1200.50')).toBe(120050);
    expect(parseAmountToPaise('0.99')).toBe(99);
    expect(parseAmountToPaise('0')).toBe(0);
  });

  it('accepts the rupee sign, commas and spaces', () => {
    expect(parseAmountToPaise(' ₹1,00,000 ')).toBe(10000000);
  });

  it('rejects anything else', () => {
    expect(parseAmountToPaise('')).toBeNull();
    expect(parseAmountToPaise('abc')).toBeNull();
    expect(parseAmountToPaise('-5')).toBeNull();
    expect(parseAmountToPaise('12.345')).toBeNull();
    expect(parseAmountToPaise('.5')).toBeNull();
    expect(parseAmountToPaise('1e3')).toBeNull();
  });
});

describe('paiseToRupeeText', () => {
  it('writes plain rupees text for form prefill', () => {
    expect(paiseToRupeeText(120050)).toBe('1200.50');
    expect(paiseToRupeeText(120000)).toBe('1200');
    expect(paiseToRupeeText(99)).toBe('0.99');
    expect(paiseToRupeeText(-250000)).toBe('-2500');
  });
});

describe('date helpers', () => {
  it('writes local YYYY-MM-DD', () => {
    expect(toDateString(new Date(2026, 11, 5))).toBe('2026-12-05');
    expect(toDateString(new Date(2026, 0, 3))).toBe('2026-01-03');
  });

  it('labels a stored date without shifting the day', () => {
    expect(formatDateLabel('2026-12-05')).toBe('5 Dec 2026');
    expect(formatDateLabel('not-a-date')).toBe('not-a-date');
  });

  it('labels a day and month with no year', () => {
    expect(formatDayMonth('2026-12-05')).toBe('5 Dec');
    expect(formatDayMonth('2026-01-14')).toBe('14 Jan');
    expect(formatDayMonth('not-a-date')).toBe('not-a-date');
  });

  it('names the month in full', () => {
    expect(formatMonthName('2026-12-05')).toBe('December');
    expect(formatMonthName('2026-06-05')).toBe('June');
    expect(formatMonthName('not-a-date')).toBe('not-a-date');
  });
});

describe('kolkataDayOfMonth', () => {
  it('reads the day of month in IST, not the local timezone', () => {
    // 18:00 UTC on the 17th is 23:30 IST on the 17th.
    expect(kolkataDayOfMonth(new Date('2026-12-17T18:00:00Z'))).toBe(17);
    // 19:00 UTC on the 17th is 00:30 IST on the 18th.
    expect(kolkataDayOfMonth(new Date('2026-12-17T19:00:00Z'))).toBe(18);
    // A UTC morning on the 1st is already the 1st in IST.
    expect(kolkataDayOfMonth(new Date('2027-01-01T00:30:00Z'))).toBe(1);
  });
});
