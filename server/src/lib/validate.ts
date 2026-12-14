import { z } from 'zod';

export const amountPaiseSchema = z.number().int().positive().safe();

const datePattern = /^\d{4}-\d{2}-\d{2}$/;

function isRealCalendarDate(value: string): boolean {
  const [year, month, day] = value.split('-').map(Number);
  if (year === undefined || month === undefined || day === undefined) {
    return false;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

/** YYYY-MM-DD calendar date used for happened-on and paid-on fields. */
export const dateStringSchema = z
  .string()
  .regex(datePattern, 'expected YYYY-MM-DD')
  .refine(isRealCalendarDate, 'not a real calendar date');

export const userIdSchema = z.string().trim().min(1).max(128);
