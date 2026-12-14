import { describe, expect, it } from 'vitest';

import { buildUpiPayUrl } from '../upi';

describe('buildUpiPayUrl', () => {
  it('builds a pay intent with paise converted to rupees', () => {
    const url = buildUpiPayUrl({
      upiId: 'atharv@okhdfc',
      payeeName: 'Atharv',
      amountPaise: 120050,
      note: 'December rent part',
    });
    expect(url.startsWith('upi://pay?')).toBe(true);
    const params = new URLSearchParams(url.slice('upi://pay?'.length));
    expect(params.get('pa')).toBe('atharv@okhdfc');
    expect(params.get('pn')).toBe('Atharv');
    expect(params.get('am')).toBe('1200.50');
    expect(params.get('cu')).toBe('INR');
    expect(params.get('tn')).toBe('December rent part');
  });

  it('formats whole rupees with two decimals and omits an empty note', () => {
    const url = buildUpiPayUrl({ upiId: 'a@ok', payeeName: 'A', amountPaise: 60000, note: '  ' });
    const params = new URLSearchParams(url.slice('upi://pay?'.length));
    expect(params.get('am')).toBe('600.00');
    expect(params.get('tn')).toBeNull();
  });

  it('rejects non-positive amounts', () => {
    expect(() =>
      buildUpiPayUrl({ upiId: 'a@ok', payeeName: 'A', amountPaise: 0, note: '' }),
    ).toThrow(RangeError);
    expect(() =>
      buildUpiPayUrl({ upiId: 'a@ok', payeeName: 'A', amountPaise: 10.5, note: '' }),
    ).toThrow(RangeError);
  });
});
