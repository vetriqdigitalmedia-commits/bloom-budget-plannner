/**
 * Reminder rules shared by the send-reminders Edge Function.
 *
 * This module is intentionally free of Deno / Supabase imports so it can be
 * unit-tested with the same fixtures as the client's src/lib/reminders.ts.
 * Titles, bodies and dedupe keys MUST stay identical to `buildReminderCandidates`
 * so an in-app reminder and a Web Push notification never duplicate each other.
 *
 * Source of truth on the client: src/lib/reminders.ts, src/lib/calc.ts,
 * src/lib/format.ts and src/lib/dates.ts.
 */

export interface ReminderBillRow {
  id: string;
  name: string;
  amount: number | string;
  due_date: string;
  status?: string | null;
  reminder_days?: number | string | null;
  is_demo?: boolean | null;
}

export interface ReminderPolicyRow {
  id: string;
  policy_name: string;
  provider?: string | null;
  policy_number?: string | null;
  payment_frequency: string;
  premium_amount: number | string;
  start_date: string;
  renewal_date: string;
  status?: string | null;
  is_demo?: boolean | null;
}

export interface ReminderSettingsRow {
  lead_days?: number | string | null;
  bill_reminders?: boolean | null;
  premium_reminders?: boolean | null;
  renewal_reminders?: boolean | null;
  fired_keys?: unknown;
}

export interface ReminderUserFormat {
  currency: string;
  locale: string;
}

export type ServerReminderKind =
  | 'bill-due'
  | 'bill-today'
  | 'bill-overdue'
  | 'premium-due'
  | 'renewal-due'
  | 'test'
  | 'system';

export interface ServerReminderCandidate {
  kind: ServerReminderKind;
  title: string;
  body: string;
  page: 'bills' | 'insurance';
  sourceId: string;
  dedupeKey: string;
  isDemo: boolean;
}

export const SERVER_LIMITS = {
  leadDaysMin: 0,
  leadDaysMax: 60,
  renewalWindowMin: 30,
} as const;

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function toFiniteNumber(value: unknown, fallback = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/** UTC calendar date as YYYY-MM-DD (the Edge Function runs in UTC). */
export function todayISO(outputDate = new Date()): string {
  return `${outputDate.getUTCFullYear()}-${pad2(outputDate.getUTCMonth() + 1)}-${pad2(outputDate.getUTCDate())}`;
}

function utcMs(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

/** Whole days from `fromISO` to `toISO` (positive when `toISO` is later). */
export function daysBetween(fromISO: string, toISO: string): number {
  return Math.round((utcMs(toISO) - utcMs(fromISO)) / DAY_MS);
}

/** Adds calendar months, clamping the day to the last day of the target month. */
export function addMonthsISO(iso: string, months: number): string {
  const [year, month, day] = iso.split('-').map(Number);
  const targetIndex = year * 12 + (month - 1) + months;
  const targetYear = Math.floor(targetIndex / 12);
  const targetMonthIndex = ((targetIndex % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonthIndex + 1, 0)).getUTCDate();
  const clampedDay = Math.min(day, lastDay);
  return `${targetYear}-${pad2(targetMonthIndex + 1)}-${pad2(clampedDay)}`;
}

const INSURANCE_STEP_MONTHS: Record<string, number> = {
  monthly: 1,
  quarterly: 3,
  'half-yearly': 6,
  yearly: 12,
};

/** Next premium due date for an active policy (null for single-premium / invalid dates). */
export function nextPremiumDate(policy: ReminderPolicyRow, today: string): string | null {
  if (policy.payment_frequency === 'single') return null;
  const step = INSURANCE_STEP_MONTHS[policy.payment_frequency];
  if (!step || !ISO_RE.test(policy.start_date ?? '')) return null;
  let candidate = policy.start_date;
  let stepCount = 0;
  while (candidate < today && stepCount < 3000) {
    stepCount += 1;
    candidate = addMonthsISO(policy.start_date, step * stepCount);
  }
  return candidate;
}

function cleanAmount(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Math.sign(value) * Number.EPSILON) * 100) / 100;
}

/** Mirrors formatMoney() in src/lib/format.ts (no forced decimals argument). */
export function formatMoneyServer(value: number, format: ReminderUserFormat): string {
  const rounded = cleanAmount(value);
  const decimals = Number.isInteger(rounded) ? 0 : 2;
  const currency = format.currency || 'INR';
  const locale = format.locale || 'en-IN';
  const make = (loc: string, cur: string) =>
    new Intl.NumberFormat(loc, {
      style: 'currency',
      currency: cur,
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  try {
    return make(locale, currency).format(rounded);
  } catch {
    try {
      return make('en-US', currency).format(rounded);
    } catch {
      return make('en-US', 'USD').format(rounded);
    }
  }
}

/** Mirrors formatDate(iso, locale) with the default { day, month: 'short', year } options. */
export function formatDateServer(iso: string, locale: string): string {
  const match = ISO_RE.exec(iso ?? '');
  if (!match) return iso || '-';
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  const make = (loc: string) =>
    new Intl.DateTimeFormat(loc, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(date);
  try {
    return make(locale || 'en-IN');
  } catch {
    return make('en-US');
  }
}

/** Defensive parse of the jsonb fired_keys column. */
export function parseFiredKeys(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((key): key is string => typeof key === 'string');
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed.filter((key): key is string => typeof key === 'string');
    } catch {
      return [];
    }
  }
  return [];
}

export interface BuildReminderInput {
  today: string;
  format: ReminderUserFormat;
  settings: ReminderSettingsRow;
  bills: ReminderBillRow[];
  policies: ReminderPolicyRow[];
}

/**
 * Works out which reminders are due for a user. Mirrors buildReminderCandidates()
 * in src/lib/reminders.ts exactly — keep both files in step.
 */
export function buildServerReminderCandidates(input: BuildReminderInput): ServerReminderCandidate[] {
  const candidates: ServerReminderCandidate[] = [];
  const { today, format, settings, bills, policies } = input;
  const lead = clampNumber(
    Math.round(toFiniteNumber(settings.lead_days, 7)),
    SERVER_LIMITS.leadDaysMin,
    SERVER_LIMITS.leadDaysMax,
  );
  const billReminders = settings.bill_reminders !== false;
  const premiumReminders = settings.premium_reminders !== false;
  const renewalReminders = settings.renewal_reminders !== false;
  const money = (amount: number) => formatMoneyServer(amount, format);
  const date = (iso: string) => formatDateServer(iso, format.locale);

  if (billReminders) {
    for (const bill of bills) {
      if (bill.status === 'paid') continue;
      const due = String(bill.due_date ?? '').slice(0, 10);
      if (!ISO_RE.test(due)) continue;
      const days = daysBetween(today, due);
      const reminderDays = bill.reminder_days;
      const billLead =
        reminderDays !== null && reminderDays !== undefined && Number.isFinite(Number(reminderDays))
          ? clampNumber(Math.round(Number(reminderDays)), 0, 60)
          : lead;
      const isDemo = bill.is_demo === true;
      const amount = toFiniteNumber(bill.amount);
      if (days < 0) {
        const late = Math.abs(days);
        candidates.push({
          kind: 'bill-overdue',
          title: `Overdue: ${bill.name}`,
          body: `${money(amount)} was due on ${date(due)} — ${late} day${late === 1 ? '' : 's'} ago.`,
          page: 'bills',
          sourceId: bill.id,
          dedupeKey: `bill:${bill.id}:${due}:overdue`,
          isDemo,
        });
      } else if (days === 0) {
        candidates.push({
          kind: 'bill-today',
          title: `Due today: ${bill.name}`,
          body: `${money(amount)} is due today (${date(due)}).`,
          page: 'bills',
          sourceId: bill.id,
          dedupeKey: `bill:${bill.id}:${due}:today`,
          isDemo,
        });
      } else if (days <= billLead) {
        candidates.push({
          kind: 'bill-due',
          title: `${bill.name} is due in ${days} day${days === 1 ? '' : 's'}`,
          body: `${money(amount)} is due on ${date(due)}.`,
          page: 'bills',
          sourceId: bill.id,
          dedupeKey: `bill:${bill.id}:${due}:upcoming`,
          isDemo,
        });
      }
    }
  }

  for (const policy of policies) {
    if (policy.status !== 'active') continue;
    const provider = String(policy.provider ?? '');
    const policyNumber = String(policy.policy_number ?? '');
    const premium = toFiniteNumber(policy.premium_amount);
    const isDemo = policy.is_demo === true;

    if (premiumReminders) {
      const next = nextPremiumDate(
        {
          ...policy,
          start_date: String(policy.start_date ?? '').slice(0, 10),
        },
        today,
      );
      if (next) {
        const days = daysBetween(today, next);
        const label = `${policy.policy_name}${policyNumber ? ` (${policyNumber})` : ''}`;
        if (days === 0) {
          candidates.push({
            kind: 'premium-due',
            title: `Premium due today: ${policy.policy_name}`,
            body: `${money(premium)} premium for ${provider || 'your insurer'} is due today. Policy ${label}.`,
            page: 'insurance',
            sourceId: policy.id,
            dedupeKey: `policy:${policy.id}:premium:${next}`,
            isDemo,
          });
        } else if (days > 0 && days <= lead) {
          candidates.push({
            kind: 'premium-due',
            title: `Premium due in ${days} day${days === 1 ? '' : 's'}: ${policy.policy_name}`,
            body: `${money(premium)} premium for ${provider || 'your insurer'} is due on ${date(next)}.`,
            page: 'insurance',
            sourceId: policy.id,
            dedupeKey: `policy:${policy.id}:premium:${next}`,
            isDemo,
          });
        }
      }
    }

    if (renewalReminders) {
      const renewalDate = String(policy.renewal_date ?? '').slice(0, 10);
      if (ISO_RE.test(renewalDate)) {
        const days = daysBetween(today, renewalDate);
        const windowDays = Math.max(lead, SERVER_LIMITS.renewalWindowMin);
        if (days < 0) {
          candidates.push({
            kind: 'renewal-due',
            title: `Renewal date passed: ${policy.policy_name}`,
            body: `The renewal date ${date(renewalDate)} has passed. Update the renewal date or check the policy status.`,
            page: 'insurance',
            sourceId: policy.id,
            dedupeKey: `policy:${policy.id}:renewal:${renewalDate}:passed`,
            isDemo,
          });
        } else if (days === 0) {
          candidates.push({
            kind: 'renewal-due',
            title: `Renewal due today: ${policy.policy_name}`,
            body: `${policy.policy_name} with ${provider || 'your insurer'} is up for renewal today.`,
            page: 'insurance',
            sourceId: policy.id,
            dedupeKey: `policy:${policy.id}:renewal:${renewalDate}`,
            isDemo,
          });
        } else if (days <= windowDays) {
          candidates.push({
            kind: 'renewal-due',
            title: `Renewal coming up: ${policy.policy_name}`,
            body: `${policy.policy_name} with ${provider || 'your insurer'} renews on ${date(renewalDate)} (in ${days} day${days === 1 ? '' : 's'}).`,
            page: 'insurance',
            sourceId: policy.id,
            dedupeKey: `policy:${policy.id}:renewal:${renewalDate}`,
            isDemo,
          });
        }
      }
    }
  }

  return candidates;
}
