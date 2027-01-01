import type {
  Account,
  Bill,
  BillFrequency,
  BloomState,
  Budget,
  CoveragePlan,
  Debt,
  EmergencyFundSettings,
  EmergencyTransaction,
  Envelope,
  Goal,
  InsurancePolicy,
  NotificationItem,
  NotificationKind,
  NotificationSettings,
  Paycheck,
  SipPlan,
  Transaction,
  UserSettings,
  ThemeName,
} from '../types';
import { STATE_VERSION } from '../types';
import {
  BILL_FREQUENCIES,
  CURRENCIES,
  DEFAULT_THEME,
  GOAL_PRIORITIES,
  INSURANCE_FREQUENCIES,
  LIMITS,
  LOCALES,
  POLICY_STATUSES,
  POLICY_TYPES,
  THEMES,
} from './constants';
import { addMonthsISO, isValidISODate, isValidMonthKey, todayISO } from './dates';
import { clamp, safeNumber, uid } from './format';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function str(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function bool(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function num(value: unknown, fallback: number = 0, min: number = 0, max: number = LIMITS.amountMax): number {
  const parsed = safeNumber(value, fallback);
  return clamp(parsed, min, max);
}

function cleanText(value: unknown, maxLength: number, fallback = ''): string {
  const text = str(value, fallback).trim();
  return text.slice(0, maxLength);
}

function optionalText(value: unknown, maxLength: number): string | undefined {
  const text = cleanText(value, maxLength);
  return text ? text : undefined;
}

function dateOr(value: unknown, fallback: string): string {
  return typeof value === 'string' && isValidISODate(value) ? value : fallback;
}

function optionalDate(value: unknown): string | undefined {
  return typeof value === 'string' && isValidISODate(value) ? value : undefined;
}

function rawId(value: unknown): string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 80 ? value.trim() : '';
}

/** Normalises a list, guaranteeing each item is an object with a unique non-empty id. */
function list<T extends { id: string }>(value: unknown, normalize: (item: Record<string, unknown>, id: string) => T | null): T[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: T[] = [];
  for (const entry of value) {
    if (!isRecord(entry)) continue;
    let id = rawId(entry.id);
    if (!id || seen.has(id)) id = uid();
    let guard = 0;
    while (seen.has(id) && guard < 5) {
      id = uid();
      guard += 1;
    }
    const item = normalize(entry, id);
    if (!item) continue;
    seen.add(id);
    result.push(item);
  }
  return result;
}

/* ------------------------------------------------------------------ */
/* Defaults                                                            */
/* ------------------------------------------------------------------ */

export function defaultSettings(): UserSettings {
  return {
    currency: 'INR',
    locale: 'en-IN',
    theme: DEFAULT_THEME,
    monthlyIncome: 0,
    onboardingDone: false,
    debtStrategy: 'avalanche',
  };
}

export function defaultCoverage(): CoveragePlan {
  return {
    age: 30,
    annualIncome: 0,
    dependents: 0,
    replacementYears: 10,
    futureGoals: 0,
    finalExpenses: 300000,
    existingSavings: 0,
  };
}

export function defaultEmergency(): EmergencyFundSettings {
  return {
    monthlyEssentialExpenses: 0,
    targetMonths: 6,
    plannedMonthlyContribution: 0,
    openingBalance: 0,
  };
}

export function defaultNotificationSettings(): NotificationSettings {
  return {
    leadDays: 7,
    billReminders: true,
    premiumReminders: true,
    renewalReminders: true,
    browserEnabled: false,
    pushEnabled: false,
    firedKeys: [],
  };
}

export function createEmptyState(): BloomState {
  return {
    version: STATE_VERSION,
    isDemo: false,
    displayName: '',
    settings: defaultSettings(),
    transactions: [],
    budgets: [],
    envelopes: [],
    paychecks: [],
    bills: [],
    goals: [],
    debts: [],
    accounts: [],
    sipPlans: [],
    policies: [],
    coverage: defaultCoverage(),
    emergency: defaultEmergency(),
    emergencyTransactions: [],
    notifications: [],
    notificationSettings: defaultNotificationSettings(),
  };
}

/* ------------------------------------------------------------------ */
/* Normaliser                                                          */
/* ------------------------------------------------------------------ */

const NOTIFICATION_KINDS: NotificationKind[] = [
  'bill-due',
  'bill-today',
  'bill-overdue',
  'premium-due',
  'renewal-due',
  'test',
  'system',
];

export function normalizeTransaction(entry: Record<string, unknown>, id: string): Transaction {
  const today = todayISO();
  const type = entry.type === 'income' ? 'income' : 'expense';
  return {
    id,
    title: cleanText(entry.title, 120, 'Untitled'),
    type,
    amount: num(entry.amount, 0),
    date: dateOr(entry.date, today),
    category: cleanText(entry.category, 60, 'Other') || 'Other',
    note: optionalText(entry.note, 400),
    isDemo: entry.isDemo === true ? true : undefined,
  };
}

export function normalizeBudget(entry: Record<string, unknown>, id: string): Budget {
  const month = typeof entry.month === 'string' && isValidMonthKey(entry.month) ? entry.month : todayISO().slice(0, 7);
  return {
    id,
    month,
    category: cleanText(entry.category, 60, 'Other') || 'Other',
    limit: num(entry.limit, 0),
    isDemo: entry.isDemo === true ? true : undefined,
  };
}

function normalizeEnvelope(entry: Record<string, unknown>, id: string): Envelope {
  return {
    id,
    category: cleanText(entry.category, 80, 'Envelope') || 'Envelope',
    amount: num(entry.amount, 0),
    used: num(entry.used, 0),
    isDemo: entry.isDemo === true ? true : undefined,
  };
}

function normalizePaycheck(entry: Record<string, unknown>, id: string): Paycheck {
  return {
    id,
    source: cleanText(entry.source, 100, 'Income') || 'Income',
    amount: num(entry.amount, 0),
    date: dateOr(entry.date, todayISO()),
    isDemo: entry.isDemo === true ? true : undefined,
  };
}

const BILL_FREQUENCY_VALUES = BILL_FREQUENCIES.map((item) => item.value);

export function normalizeBill(entry: Record<string, unknown>, id: string): Bill {
  const frequency = BILL_FREQUENCY_VALUES.includes(entry.frequency as BillFrequency)
    ? (entry.frequency as BillFrequency)
    : 'one-time';
  return {
    id,
    name: cleanText(entry.name, 120, 'Bill') || 'Bill',
    amount: num(entry.amount, 0),
    due: dateOr(entry.due, todayISO()),
    category: cleanText(entry.category, 60, 'Custom') || 'Custom',
    frequency,
    status: entry.status === 'paid' ? 'paid' : 'unpaid',
    reminderDays:
      entry.reminderDays === null || entry.reminderDays === undefined || entry.reminderDays === ''
        ? undefined
        : Math.round(num(entry.reminderDays, 0, 0, 60)),
    lastPaidDate: optionalDate(entry.lastPaidDate),
    notes: optionalText(entry.notes, 400),
    isDemo: entry.isDemo === true ? true : undefined,
  };
}

const PRIORITY_VALUES: string[] = GOAL_PRIORITIES.map((item) => item.value);

function normalizeGoal(entry: Record<string, unknown>, id: string): Goal {
  const priority =
    typeof entry.priority === 'string' && PRIORITY_VALUES.includes(entry.priority)
      ? (entry.priority as Goal['priority'])
      : undefined;
  return {
    id,
    name: cleanText(entry.name, 120, 'Goal') || 'Goal',
    target: num(entry.target, 0),
    saved: num(entry.saved, 0),
    targetDate: optionalDate(entry.targetDate),
    priority,
    note: optionalText(entry.note, 300),
    isDemo: entry.isDemo === true ? true : undefined,
  };
}

function normalizeDebt(entry: Record<string, unknown>, id: string): Debt {
  return {
    id,
    name: cleanText(entry.name, 120, 'Debt') || 'Debt',
    balance: num(entry.balance, 0),
    apr: num(entry.apr, 0, 0, 100),
    minimum: num(entry.minimum, 0),
    isDemo: entry.isDemo === true ? true : undefined,
  };
}

export function normalizeAccount(entry: Record<string, unknown>, id: string): Account {
  const type = entry.type === 'Liability' ? 'Liability' : 'Asset';
  return {
    id,
    name: cleanText(entry.name, 120, 'Account') || 'Account',
    type,
    kind: cleanText(entry.kind, 60, type === 'Liability' ? 'Other liability' : 'Other asset') || 'Other',
    balance: num(entry.balance, 0),
    isDemo: entry.isDemo === true ? true : undefined,
  };
}

export function normalizeSipPlan(entry: Record<string, unknown>, id: string): SipPlan {
  return {
    id,
    name: cleanText(entry.name, 120, 'SIP plan') || 'SIP plan',
    monthlyInvestment: num(entry.monthlyInvestment, 0),
    annualReturn: num(entry.annualReturn, 12, LIMITS.sipReturn.min, LIMITS.sipReturn.max),
    years: Math.round(num(entry.years, 10, LIMITS.sipYears.min, LIMITS.sipYears.max)),
    stepUpPct: num(entry.stepUpPct, 0, LIMITS.sipStepUp.min, LIMITS.sipStepUp.max),
    startDate: optionalDate(entry.startDate),
    isDemo: entry.isDemo === true ? true : undefined,
  };
}

const INSURANCE_FREQUENCY_VALUES = INSURANCE_FREQUENCIES.map((item) => item.value);
const POLICY_STATUS_VALUES = POLICY_STATUSES.map((item) => item.value);

export function normalizePolicy(entry: Record<string, unknown>, id: string): InsurancePolicy {
  const startDate = dateOr(entry.startDate, todayISO());
  const renewalDate = dateOr(entry.renewalDate, addMonthsISO(startDate, 12));
  return {
    id,
    policyName: cleanText(entry.policyName, 120, 'Policy') || 'Policy',
    provider: cleanText(entry.provider, 120, '') || '',
    policyNumber: cleanText(entry.policyNumber, 80, '') || '',
    policyType: POLICY_TYPES.includes(entry.policyType as InsurancePolicy['policyType'])
      ? (entry.policyType as InsurancePolicy['policyType'])
      : 'Term',
    premiumAmount: num(entry.premiumAmount, 0),
    paymentFrequency: INSURANCE_FREQUENCY_VALUES.includes(entry.paymentFrequency as InsurancePolicy['paymentFrequency'])
      ? (entry.paymentFrequency as InsurancePolicy['paymentFrequency'])
      : 'yearly',
    coverageAmount: num(entry.coverageAmount, 0),
    nominee: cleanText(entry.nominee, 120, '') || '',
    startDate,
    renewalDate,
    status: POLICY_STATUS_VALUES.includes(entry.status as InsurancePolicy['status'])
      ? (entry.status as InsurancePolicy['status'])
      : 'active',
    notes: optionalText(entry.notes, 400),
    isDemo: entry.isDemo === true ? true : undefined,
  };
}

function normalizeEmergencyTx(entry: Record<string, unknown>, id: string): EmergencyTransaction {
  return {
    id,
    type: entry.type === 'withdrawal' ? 'withdrawal' : 'contribution',
    amount: num(entry.amount, 0),
    date: dateOr(entry.date, todayISO()),
    note: optionalText(entry.note, 240),
    isDemo: entry.isDemo === true ? true : undefined,
  };
}

function normalizeNotification(entry: Record<string, unknown>, id: string): NotificationItem | null {
  const dedupeKey = cleanText(entry.dedupeKey, 240);
  if (!dedupeKey) return null;
  const createdAtRaw = str(entry.createdAt);
  const createdAt = Number.isNaN(new Date(createdAtRaw).getTime()) ? new Date().toISOString() : createdAtRaw;
  const kind = NOTIFICATION_KINDS.includes(entry.kind as NotificationKind) ? (entry.kind as NotificationKind) : 'system';
  return {
    id,
    kind,
    title: cleanText(entry.title, 160, 'Notification') || 'Notification',
    body: cleanText(entry.body, 500, ''),
    createdAt,
    read: entry.read === true,
    page: typeof entry.page === 'string' ? (entry.page as NotificationItem['page']) : undefined,
    sourceId: typeof entry.sourceId === 'string' ? entry.sourceId : undefined,
    dedupeKey,
    isDemo: entry.isDemo === true ? true : undefined,
  };
}

export function normalizeCoverage(value: unknown): CoveragePlan {
  const base = defaultCoverage();
  if (!isRecord(value)) return base;
  return {
    age: Math.round(num(value.age, base.age, 18, 100)),
    annualIncome: num(value.annualIncome, base.annualIncome),
    dependents: Math.round(num(value.dependents, base.dependents, 0, 20)),
    replacementYears: num(value.replacementYears, base.replacementYears, 0, 40),
    futureGoals: num(value.futureGoals, base.futureGoals),
    finalExpenses: num(value.finalExpenses, base.finalExpenses),
    existingSavings: num(value.existingSavings, base.existingSavings),
    isDemo: value.isDemo === true ? true : undefined,
  };
}

export function normalizeEmergency(value: unknown): EmergencyFundSettings {
  const base = defaultEmergency();
  if (!isRecord(value)) return base;
  const months = value.targetMonths === 3 || value.targetMonths === 6 || value.targetMonths === 12 ? value.targetMonths : 6;
  return {
    monthlyEssentialExpenses: num(value.monthlyEssentialExpenses, base.monthlyEssentialExpenses),
    targetMonths: months,
    plannedMonthlyContribution: num(value.plannedMonthlyContribution, base.plannedMonthlyContribution),
    openingBalance: num(value.openingBalance, base.openingBalance),
    isDemo: value.isDemo === true ? true : undefined,
  };
}

export function normalizeNotificationSettings(value: unknown): NotificationSettings {
  const base = defaultNotificationSettings();
  if (!isRecord(value)) return base;
  const firedKeys = Array.isArray(value.firedKeys)
    ? [...new Set(value.firedKeys.filter((key): key is string => typeof key === 'string' && key.length > 0))].slice(-600)
    : [];
  return {
    leadDays: Math.round(num(value.leadDays, base.leadDays, LIMITS.leadDays.min, LIMITS.leadDays.max)),
    billReminders: bool(value.billReminders, base.billReminders),
    premiumReminders: bool(value.premiumReminders, base.premiumReminders),
    renewalReminders: bool(value.renewalReminders, base.renewalReminders),
    browserEnabled: bool(value.browserEnabled, base.browserEnabled),
    pushEnabled: bool(value.pushEnabled, base.pushEnabled),
    firedKeys,
  };
}

export function normalizeUserSettings(value: unknown): UserSettings {
  const base = defaultSettings();
  if (!isRecord(value)) return base;
  const currency = typeof value.currency === 'string' && CURRENCIES.some((c) => c.code === value.currency) ? value.currency : base.currency;
  const locale = typeof value.locale === 'string' && LOCALES.some((l) => l.code === value.locale) ? value.locale : base.locale;
  const theme = typeof value.theme === 'string' && THEMES.some((t) => t.value === value.theme)
    ? (value.theme as ThemeName)
    : base.theme;
  return {
    currency,
    locale,
    theme,
    monthlyIncome: num(value.monthlyIncome, 0),
    onboardingDone: bool(value.onboardingDone, false),
    debtStrategy: value.debtStrategy === 'snowball' ? 'snowball' : 'avalanche',
  };
}

/**
 * Turns unknown data (a backup, a device cache, or an older shape) into a valid
 * BloomState. Missing or malformed fields fall back safely; nothing is deleted
 * here because the caller decides when to persist the result.
 */
export function normalizeState(raw: unknown): BloomState {
  const base = createEmptyState();
  if (!isRecord(raw)) return base;

  const budgets: Budget[] = [];
  const seenBudgets = new Set<string>();
  for (const budget of list(raw.budgets, normalizeBudget)) {
    const key = `${budget.month}|${budget.category.toLowerCase()}`;
    if (seenBudgets.has(key)) continue;
    seenBudgets.add(key);
    budgets.push(budget);
  }

  const notifications: NotificationItem[] = [];
  const seenKeys = new Set<string>();
  for (const item of list(raw.notifications, normalizeNotification)) {
    if (seenKeys.has(item.dedupeKey)) continue;
    seenKeys.add(item.dedupeKey);
    notifications.push(item);
  }
  notifications.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const state: BloomState = {
    version: STATE_VERSION,
    isDemo: raw.isDemo === true,
    displayName: cleanText(raw.displayName, 60),
    settings: normalizeUserSettings(raw.settings),
    transactions: list(raw.transactions, normalizeTransaction),
    budgets,
    envelopes: list(raw.envelopes, normalizeEnvelope),
    paychecks: list(raw.paychecks, normalizePaycheck),
    bills: list(raw.bills, normalizeBill),
    goals: list(raw.goals, normalizeGoal),
    debts: list(raw.debts, normalizeDebt),
    accounts: list(raw.accounts, normalizeAccount),
    sipPlans: list(raw.sipPlans, normalizeSipPlan),
    policies: list(raw.policies, normalizePolicy),
    coverage: normalizeCoverage(raw.coverage),
    emergency: normalizeEmergency(raw.emergency),
    emergencyTransactions: list(raw.emergencyTransactions, normalizeEmergencyTx),
    notifications: notifications.slice(0, 300),
    notificationSettings: normalizeNotificationSettings(raw.notificationSettings),
  };
  return state;
}

/* ------------------------------------------------------------------ */
/* Queries                                                             */
/* ------------------------------------------------------------------ */

export function isStateEmpty(state: BloomState): boolean {
  return (
    state.transactions.length === 0 &&
    state.budgets.length === 0 &&
    state.envelopes.length === 0 &&
    state.paychecks.length === 0 &&
    state.bills.length === 0 &&
    state.goals.length === 0 &&
    state.debts.length === 0 &&
    state.accounts.length === 0 &&
    state.sipPlans.length === 0 &&
    state.policies.length === 0 &&
    state.emergencyTransactions.length === 0 &&
    state.emergency.monthlyEssentialExpenses === 0 &&
    state.emergency.openingBalance === 0
  );
}

export interface RecordCounts {
  transactions: number;
  budgets: number;
  envelopes: number;
  paychecks: number;
  bills: number;
  goals: number;
  debts: number;
  accounts: number;
  sipPlans: number;
  policies: number;
  emergencyTransactions: number;
}

export function countRecords(state: Pick<BloomState,
  'transactions' | 'budgets' | 'envelopes' | 'paychecks' | 'bills' | 'goals' | 'debts' | 'accounts' | 'sipPlans' | 'policies' | 'emergencyTransactions'
>): RecordCounts {
  return {
    transactions: state.transactions.length,
    budgets: state.budgets.length,
    envelopes: state.envelopes.length,
    paychecks: state.paychecks.length,
    bills: state.bills.length,
    goals: state.goals.length,
    debts: state.debts.length,
    accounts: state.accounts.length,
    sipPlans: state.sipPlans.length,
    policies: state.policies.length,
    emergencyTransactions: state.emergencyTransactions.length,
  };
}

export function totalRecordCount(counts: RecordCounts): number {
  return Object.values(counts).reduce((sum, value) => sum + value, 0);
}
