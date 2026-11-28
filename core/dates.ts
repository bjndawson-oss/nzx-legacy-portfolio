/**
 * Calendar-date helpers. Dates are plain ISO strings "YYYY-MM-DD" (docs/03 §1):
 * no time zones, no clock. Calculations use UTC internally so they never shift.
 */

export type IsoDate = string;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function build(year: number, month: number, day: number): IsoDate | null {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1) return null;
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null; // e.g. 31/02
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** "27/11/2026" → "2026-11-27" (day first, as investing.com NZ exports). */
export function parseDayMonthYear(text: string): IsoDate | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text.trim());
  if (!m) return null;
  return build(Number(m[3]), Number(m[2]), Number(m[1]));
}

/** "Sep 30, 2026" → "2026-09-30". */
export function parseMonthNameDate(text: string): IsoDate | null {
  const m = /^([A-Z][a-z]{2}) (\d{1,2}), (\d{4})$/.exec(text.trim());
  if (!m) return null;
  const month = MONTHS.indexOf(m[1] ?? "") + 1;
  if (month === 0) return null;
  return build(Number(m[3]), month, Number(m[2]));
}

/** 0 = Sunday … 6 = Saturday */
export function weekday(date: IsoDate): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

export function isWeekend(date: IsoDate): boolean {
  const d = weekday(date);
  return d === 0 || d === 6;
}

/** Whole days from a to b (b − a). */
export function daysBetween(a: IsoDate, b: IsoDate): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** date + n calendar days (n may be negative). */
export function addDays(date: IsoDate, n: number): IsoDate {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

/** Same calendar date n years later/earlier; 29 Feb becomes 28 Feb in non-leap years. */
export function addYears(date: IsoDate, n: number): IsoDate {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return build(y + n, m, d) ?? build(y + n, m, d - 1) ?? date;
}

/** Monday–Friday days in (a, b]. NZX public holidays aren't known yet, so this slightly over-counts. */
export function weekdaysBetween(a: IsoDate, b: IsoDate): number {
  let count = 0;
  for (let d = addDays(a, 1); d <= b; d = addDays(d, 1)) if (!isWeekend(d)) count++;
  return count;
}
