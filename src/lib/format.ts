const paiseFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const rupeeFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

/**
 * Rupees text to integer paise, parsed digit by digit so no float rounding
 * creeps in (decision D-019). Accepts an optional ₹ sign and commas.
 * Returns null for anything that is not a plain decimal amount.
 */
export function parseAmountToPaise(text: string): number | null {
  const cleaned = text.trim().replace(/[₹,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) {
    return null;
  }
  const [rupeesPart, paisePart = ''] = cleaned.split('.');
  const paise = Number(rupeesPart) * 100 + Number(paisePart.padEnd(2, '0') || '0');
  return Number.isSafeInteger(paise) ? paise : null;
}

/** Local YYYY-MM-DD for a Date, the storage shape for happened-on dates (D-011). */
export function toDateString(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/** Integer paise to plain rupees text for form prefill, like "1200.50" or "1200". */
export function paiseToRupeeText(amountPaise: number): string {
  const sign = amountPaise < 0 ? '-' : '';
  const absolute = Math.abs(amountPaise);
  const rupees = Math.floor(absolute / 100);
  const paise = absolute % 100;
  return paise === 0 ? `${sign}${rupees}` : `${sign}${rupees}.${String(paise).padStart(2, '0')}`;
}

/**
 * Current day of month in IST. Recurring due days follow Indian time
 * (D-015, D-017), not the device's clock timezone.
 */
export function kolkataDayOfMonth(now: Date = new Date()): number {
  const iso = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  return Number(iso.slice(8, 10));
}

const dayFormatter = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

/** YYYY-MM-DD to a short local label like "5 Dec 2026". Parts parse locally, so no timezone shift. */
export function formatDateLabel(dateString: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateString);
  if (!match) {
    return dateString;
  }
  const [, year, month, day] = match;
  return dayFormatter.format(new Date(Number(year), Number(month) - 1, Number(day)));
}

const dayMonthFormatter = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
});

const monthFormatter = new Intl.DateTimeFormat('en-IN', {
  month: 'long',
});

function parseDateString(dateString: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateString);
  if (!match) {
    return null;
  }
  const [, year, month, day] = match;
  return new Date(Number(year), Number(month) - 1, Number(day));
}

/** YYYY-MM-DD to a label like "5 Dec" with no year, for timeline rows. */
export function formatDayMonth(dateString: string): string {
  const date = parseDateString(dateString);
  return date ? dayMonthFormatter.format(date) : dateString;
}

/** YYYY-MM-DD to the full month name like "December", for period summaries. */
export function formatMonthName(dateString: string): string {
  const date = parseDateString(dateString);
  return date ? monthFormatter.format(date) : dateString;
}

/** Integer paise to an INR label. Whole rupees show no paise; leftover paise stay visible. */
export function formatPaise(amountPaise: number): string {
  const rupees = Math.abs(amountPaise) / 100;
  return amountPaise % 100 === 0 ? rupeeFormatter.format(rupees) : paiseFormatter.format(rupees);
}
