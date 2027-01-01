import type {
  Account,
  Bill,
  BillFrequency,
  BloomState,
  Budget,
  Debt,
  Envelope,
  Goal,
  Paycheck,
  Transaction,
} from '../types';
import { LEGACY_STORAGE_KEY } from '../types';
import { CURRENCIES, LOCALES } from './constants';
import { isValidISODate, isValidMonthKey, todayISO } from './dates';
import { clamp, round2, safeNumber } from './format';
import {
  normalizeAccount,
  normalizeBill,
  normalizeBudget,
  normalizeTransaction,
} from './state';

/** Shape of the original single-file Bloom demo's localStorage document. */
export interface LegacyData {
  currency?: string;
  locale?: string;
  transactions?: unknown[];
  budgets?: unknown[];
  bills?: unknown[];
  goals?: unknown[];
  debts?: unknown[];
  envelopes?: unknown[];
  accounts?: unknown[];
  subscriptions?: unknown[];
  paychecks?: unknown[];
}

const LEGACY_ARRAY_KEYS = [
  'transactions',
  'budgets',
  'bills',
  'goals',
  'debts',
  'envelopes',
  'accounts',
  'subscriptions',
  'paychecks',
] as const;

export interface LegacySummary {
  transactions: number;
  budgets: number;
  bills: number;
  subscriptions: number;
  goals: number;
  debts: number;
  envelopes: number;
  accounts: number;
  paychecks: number;
  total: number;
}

export function emptyLegacySummary(): LegacySummary {
  return {
    transactions: 0,
    budgets: 0,
    bills: 0,
    subscriptions: 0,
    goals: 0,
    debts: 0,
    envelopes: 0,
    accounts: 0,
    paychecks: 0,
    total: 0,
  };
}

export function parseLegacyData(raw: unknown): LegacyData | null {
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const result: LegacyData = {};
  let recognised = false;
  for (const key of LEGACY_ARRAY_KEYS) {
    if (Array.isArray(record[key])) {
      result[key] = record[key] as unknown[];
      recognised = true;
    }
  }
  if (typeof record.currency === 'string') result.currency = record.currency;
  if (typeof record.locale === 'string') result.locale = record.locale;
  if (!recognised && !result.currency && !result.locale) return null;
  return result;
}

export function summarizeLegacy(data: LegacyData): LegacySummary {
  const summary = emptyLegacySummary();
  summary.transactions = data.transactions?.length ?? 0;
  summary.budgets = data.budgets?.length ?? 0;
  summary.bills = data.bills?.length ?? 0;
  summary.subscriptions = data.subscriptions?.length ?? 0;
  summary.goals = data.goals?.length ?? 0;
  summary.debts = data.debts?.length ?? 0;
  summary.envelopes = data.envelopes?.length ?? 0;
  summary.accounts = data.accounts?.length ?? 0;
  summary.paychecks = data.paychecks?.length ?? 0;
  summary.total =
    summary.transactions +
    summary.budgets +
    summary.bills +
    summary.subscriptions +
    summary.goals +
    summary.debts +
    summary.envelopes +
    summary.accounts +
    summary.paychecks;
  return summary;
}

function safeStorage(): Storage | undefined {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : undefined;
  } catch {
    return undefined;
  }
}

/** Reads the old demo's data without ever modifying or deleting it. */
export function readLegacyData(storage: Storage | undefined = safeStorage()): LegacyData | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return null;
    return parseLegacyData(raw);
  } catch {
    return null;
  }
}

export function legacyPromptKey(scope: string): string {
  return `bloom-legacy-prompt-dismissed:${scope}`;
}

export function isLegacyPromptDismissed(scope: string): boolean {
  try {
    return (safeStorage()?.getItem(legacyPromptKey(scope)) ?? null) === '1';
  } catch {
    return false;
  }
}

export function dismissLegacyPrompt(scope: string): void {
  try {
    safeStorage()?.setItem(legacyPromptKey(scope), '1');
  } catch {
    // Storage might be unavailable (private mode); the prompt simply shows again next time.
  }
}

export function resetLegacyPrompt(scope: string): void {
  try {
    safeStorage()?.removeItem(legacyPromptKey(scope));
  } catch {
    // Ignore.
  }
}

function hashString(input: string): string {
  let hash = 5381;
  for (let index = 0; index < input.length; index += 1) {
    hash = ((hash << 5) + hash + input.charCodeAt(index)) | 0;
  }
  return (hash >>> 0).toString(36);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Deterministic id for a legacy record: re-importing the same legacy data
 * produces the same ids, so existing records are detected and skipped.
 */
function legacyId(kind: string, rawId: unknown, record: Record<string, unknown>, index: number): string {
  let suffix: string;
  if (typeof rawId === 'string' && rawId.trim()) {
    suffix = rawId.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) || hashString(rawId);
  } else {
    suffix = `${hashString(JSON.stringify(record))}${index.toString(36)}`;
  }
  return `legacy-${kind}-${suffix}`;
}

const SUBSCRIPTION_FREQUENCY: Record<string, BillFrequency> = {
  weekly: 'weekly',
  monthly: 'monthly',
  quarterly: 'quarterly',
  yearly: 'yearly',
  annually: 'yearly',
};

export interface LegacyImportResult {
  state: BloomState;
  added: LegacySummary;
}

/**
 * Merges the old demo's records into a BloomState. Existing records are never
 * overwritten or deleted; duplicates (same deterministic id, or the same
 * budget month + category) are skipped. Re-importing is therefore idempotent.
 */
export function importLegacyData(legacy: LegacyData, existing: BloomState, today = todayISO()): LegacyImportResult {
  const added = emptyLegacySummary();

  const existingIds = {
    transactions: new Set(existing.transactions.map((item) => item.id)),
    budgets: new Set(existing.budgets.map((item) => `${item.month}|${item.category.toLowerCase()}`)),
    bills: new Set(existing.bills.map((item) => item.id)),
    goals: new Set(existing.goals.map((item) => item.id)),
    debts: new Set(existing.debts.map((item) => item.id)),
    envelopes: new Set(existing.envelopes.map((item) => item.id)),
    accounts: new Set(existing.accounts.map((item) => item.id)),
    paychecks: new Set(existing.paychecks.map((item) => item.id)),
  };

  const transactions: Transaction[] = [];
  (legacy.transactions ?? []).forEach((raw, index) => {
    if (!isRecord(raw)) return;
    const id = legacyId('tx', raw.id, raw, index);
    if (existingIds.transactions.has(id)) return;
    existingIds.transactions.add(id);
    const item = normalizeTransaction({ ...raw, isDemo: undefined }, id);
    transactions.push(item);
    added.transactions += 1;
  });

  const budgets: Budget[] = [];
  (legacy.budgets ?? []).forEach((raw, index) => {
    if (!isRecord(raw)) return;
    if (raw.limit === undefined || raw.limit === null || raw.limit === '') return;
    const month = typeof raw.month === 'string' && isValidMonthKey(raw.month) ? raw.month : today.slice(0, 7);
    const category = typeof raw.category === 'string' && raw.category.trim() ? raw.category.trim() : 'Other';
    const key = `${month}|${category.toLowerCase()}`;
    if (existingIds.budgets.has(key)) return;
    existingIds.budgets.add(key);
    const id = legacyId('budget', raw.id, raw, index);
    budgets.push(normalizeBudget({ ...raw, month, category, isDemo: undefined }, id));
    added.budgets += 1;
  });

  const bills: Bill[] = [];
  (legacy.bills ?? []).forEach((raw, index) => {
    if (!isRecord(raw)) return;
    const id = legacyId('bill', raw.id, raw, index);
    if (existingIds.bills.has(id)) return;
    existingIds.bills.add(id);
    bills.push(
      normalizeBill(
        {
          ...raw,
          // Old bills were one-off reminders with a Paid/Unpaid toggle; keep that meaning.
          frequency: 'one-time',
          status: raw.status === 'Paid' || raw.status === 'paid' ? 'paid' : 'unpaid',
          isDemo: undefined,
        },
        id,
      ),
    );
    added.bills += 1;
  });

  (legacy.subscriptions ?? []).forEach((raw, index) => {
    if (!isRecord(raw)) return;
    const id = legacyId('subscription', raw.id, raw, index);
    if (existingIds.bills.has(id)) return;
    existingIds.bills.add(id);
    const cycle = typeof raw.cycle === 'string' ? raw.cycle.trim().toLowerCase() : '';
    bills.push(
      normalizeBill(
        {
          name: raw.name,
          amount: raw.amount,
          due: isValidISODate(String(raw.nextDate ?? '')) ? raw.nextDate : today,
          category: 'Subscription',
          frequency: SUBSCRIPTION_FREQUENCY[cycle] ?? 'monthly',
          status: 'unpaid',
          isDemo: undefined,
        },
        id,
      ),
    );
    added.subscriptions += 1;
  });

  const goals: Goal[] = [];
  (legacy.goals ?? []).forEach((raw, index) => {
    if (!isRecord(raw)) return;
    const id = legacyId('goal', raw.id, raw, index);
    if (existingIds.goals.has(id)) return;
    existingIds.goals.add(id);
    goals.push({
      id,
      name: String(raw.name ?? 'Goal').trim() || 'Goal',
      target: clamp(safeNumber(raw.target, 0), 0, 9_999_999_999),
      saved: clamp(safeNumber(raw.saved, 0), 0, 9_999_999_999),
    });
    added.goals += 1;
  });

  const debts: Debt[] = [];
  (legacy.debts ?? []).forEach((raw, index) => {
    if (!isRecord(raw)) return;
    const id = legacyId('debt', raw.id, raw, index);
    if (existingIds.debts.has(id)) return;
    existingIds.debts.add(id);
    debts.push({
      id,
      name: String(raw.name ?? 'Debt').trim() || 'Debt',
      balance: round2(Math.max(0, safeNumber(raw.balance, 0))),
      apr: clamp(safeNumber(raw.apr, 0), 0, 100),
      minimum: round2(Math.max(0, safeNumber(raw.minimum, 0))),
    });
    added.debts += 1;
  });

  const envelopes: Envelope[] = [];
  (legacy.envelopes ?? []).forEach((raw, index) => {
    if (!isRecord(raw)) return;
    const id = legacyId('envelope', raw.id, raw, index);
    if (existingIds.envelopes.has(id)) return;
    existingIds.envelopes.add(id);
    envelopes.push({
      id,
      category: String(raw.category ?? 'Envelope').trim() || 'Envelope',
      amount: clamp(safeNumber(raw.amount, 0), 0, 9_999_999_999),
      used: clamp(safeNumber(raw.used, 0), 0, 9_999_999_999),
    });
    added.envelopes += 1;
  });

  const accounts: Account[] = [];
  (legacy.accounts ?? []).forEach((raw, index) => {
    if (!isRecord(raw)) return;
    const id = legacyId('account', raw.id, raw, index);
    if (existingIds.accounts.has(id)) return;
    existingIds.accounts.add(id);
    accounts.push(normalizeAccount({ ...raw, isDemo: undefined }, id));
    added.accounts += 1;
  });

  const paychecks: Paycheck[] = [];
  (legacy.paychecks ?? []).forEach((raw, index) => {
    if (!isRecord(raw)) return;
    const id = legacyId('paycheck', raw.id, raw, index);
    if (existingIds.paychecks.has(id)) return;
    existingIds.paychecks.add(id);
    paychecks.push({
      id,
      source: String(raw.source ?? 'Income').trim() || 'Income',
      amount: clamp(safeNumber(raw.amount, 0), 0, 9_999_999_999),
      date: isValidISODate(String(raw.date ?? '')) ? String(raw.date) : today,
    });
    added.paychecks += 1;
  });

  const currency =
    typeof legacy.currency === 'string' && CURRENCIES.some((c) => c.code === legacy.currency)
      ? legacy.currency
      : existing.settings.currency;
  const locale =
    typeof legacy.locale === 'string' && LOCALES.some((l) => l.code === legacy.locale)
      ? legacy.locale
      : existing.settings.locale;

  added.total =
    added.transactions +
    added.budgets +
    added.bills +
    added.subscriptions +
    added.goals +
    added.debts +
    added.envelopes +
    added.accounts +
    added.paychecks;

  return {
    added,
    state: {
      ...existing,
      settings: { ...existing.settings, currency, locale, onboardingDone: true },
      transactions: [...existing.transactions, ...transactions],
      budgets: [...existing.budgets, ...budgets],
      bills: [...existing.bills, ...bills],
      goals: [...existing.goals, ...goals],
      debts: [...existing.debts, ...debts],
      envelopes: [...existing.envelopes, ...envelopes],
      accounts: [...existing.accounts, ...accounts],
      paychecks: [...existing.paychecks, ...paychecks],
    },
  };
}
