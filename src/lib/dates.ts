/**
 * Calendar-date helpers. Every date in Bloom is a plain local calendar date
 * (YYYY-MM-DD). We never use `toISOString()` on local dates, because that can
 * shift a date by a day for users east or west of UTC.
 */

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_RE = /^(\d{4})-(\d{2})$/;
const DAY_MS = 86_400_000;

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function toISODate(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function todayISO(): string {
  return toISODate(new Date());
}

export function parseISODate(iso: string): Date | null {
  const match = ISO_RE.exec(iso ?? '');
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return date;
}

export function isValidISODate(iso: string): boolean {
  return parseISODate(iso) !== null;
}

export function isValidMonthKey(month: string): boolean {
  const match = MONTH_RE.exec(month ?? '');
  if (!match) return false;
  const m = Number(match[2]);
  return m >= 1 && m <= 12;
}

function utcMs(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

export function addDaysISO(iso: string, days: number): string {
  const ms = utcMs(iso) + days * DAY_MS;
  const date = new Date(ms);
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

/** Adds calendar months, clamping the day to the last day of the target month (31 Jan + 1 → 28/29 Feb). */
export function addMonthsISO(iso: string, months: number): string {
  const [year, month, day] = iso.split('-').map(Number);
  const targetIndex = year * 12 + (month - 1) + months;
  const targetYear = Math.floor(targetIndex / 12);
  const targetMonthIndex = ((targetIndex % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonthIndex + 1, 0)).getUTCDate();
  const clampedDay = Math.min(day, lastDay);
  return `${targetYear}-${pad2(targetMonthIndex + 1)}-${pad2(clampedDay)}`;
}

/** Whole days from `fromISO` to `toISO`. Positive when `toISO` is later. */
export function daysBetween(fromISO: string, toISO: string): number {
  return Math.round((utcMs(toISO) - utcMs(fromISO)) / DAY_MS);
}

export function monthKeyOf(iso: string): string {
  return (iso ?? '').slice(0, 7);
}

export function currentMonthKey(today = todayISO()): string {
  return today.slice(0, 7);
}

export function monthStart(month: string): string {
  return `${month}-01`;
}

export function monthEnd(month: string): string {
  const [year, m] = month.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, m, 0)).getUTCDate();
  return `${month}-${pad2(lastDay)}`;
}

export function addMonthsToMonth(month: string, delta: number): string {
  const [year, m] = month.split('-').map(Number);
  const index = year * 12 + (m - 1) + delta;
  const targetYear = Math.floor(index / 12);
  const targetMonth = ((index % 12) + 12) % 12 + 1;
  return `${targetYear}-${pad2(targetMonth)}`;
}

/** Ascending list of the `count` months ending with `endMonth`. */
export function lastNMonths(endMonth: string, count: number): string[] {
  const months: string[] = [];
  for (let offset = count - 1; offset >= 0; offset -= 1) {
    months.push(addMonthsToMonth(endMonth, -offset));
  }
  return months;
}

export function monthLabel(month: string, locale = 'en-IN'): string {
  const date = parseISODate(monthStart(month));
  if (!date) return month;
  try {
    return new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(date);
  } catch {
    return new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' }).format(date);
  }
}

export function shortMonthLabel(month: string, locale = 'en-IN'): string {
  const date = parseISODate(monthStart(month));
  if (!date) return month;
  try {
    return new Intl.DateTimeFormat(locale, { month: 'short' }).format(date);
  } catch {
    return new Intl.DateTimeFormat('en-US', { month: 'short' }).format(date);
  }
}

export function formatDate(
  iso: string,
  locale = 'en-IN',
  options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' },
): string {
  const date = parseISODate(iso);
  if (!date) return iso || '—';
  try {
    return new Intl.DateTimeFormat(locale, options).format(date);
  } catch {
    return new Intl.DateTimeFormat('en-US', options).format(date);
  }
}

export function formatDateTime(isoTimestamp: string, locale = 'en-IN'): string {
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) return isoTimestamp;
  try {
    return new Intl.DateTimeFormat(locale, {
      day: 'numeric',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
    }).format(date);
  } catch {
    return date.toLocaleString();
  }
}

export function formatTime(timestamp: number, locale = 'en-IN'): string {
  try {
    return new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).format(new Date(timestamp));
  } catch {
    return new Date(timestamp).toLocaleTimeString();
  }
}

export type DueTone = 'overdue' | 'today' | 'soon' | 'later' | 'paid';

export interface DueInfo {
  days: number;
  tone: DueTone;
  label: string;
}

/** Describes a due date relative to `today` for chips and reminders. */
export function dueInfo(dueISO: string, today = todayISO(), paid = false): DueInfo {
  const days = daysBetween(today, dueISO);
  if (paid) return { days, tone: 'paid', label: 'Paid' };
  if (days < 0) {
    const n = Math.abs(days);
    return { days, tone: 'overdue', label: `Overdue by ${n} day${n === 1 ? '' : 's'}` };
  }
  if (days === 0) return { days, tone: 'today', label: 'Due today' };
  if (days === 1) return { days, tone: 'soon', label: 'Due tomorrow' };
  if (days <= 7) return { days, tone: 'soon', label: `Due in ${days} days` };
  return { days, tone: 'later', label: `Due in ${days} days` };
}

export function monthNameShort(month: string, locale = 'en-IN'): string {
  const date = parseISODate(monthStart(month));
  if (!date) return month;
  try {
    return new Intl.DateTimeFormat(locale, { month: 'short', year: '2-digit' }).format(date);
  } catch {
    return month;
  }
}
