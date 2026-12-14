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

/** Integer paise to an INR label. Whole rupees show no paise; leftover paise stay visible. */
export function formatPaise(amountPaise: number): string {
  const rupees = Math.abs(amountPaise) / 100;
  return amountPaise % 100 === 0 ? rupeeFormatter.format(rupees) : paiseFormatter.format(rupees);
}
