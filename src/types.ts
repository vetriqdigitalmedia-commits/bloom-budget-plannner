/**
 * Bloom domain types.
 *
 * `BloomState` is the single client-side document. Every collection maps 1:1 to a
 * Supabase table (see `COLLECTION_SPECS` and `SINGLETON_SPECS` in src/lib/cloud.ts),
 * so cloud sync can diff it table by table.
 */

export type ThemeName = 'emerald' | 'ocean' | 'lavender' | 'rose' | 'dark';

export type TransactionType = 'income' | 'expense';

export type BillFrequency = 'one-time' | 'weekly' | 'monthly' | 'quarterly' | 'half-yearly' | 'yearly';
export type BillStatus = 'unpaid' | 'paid';
export type BillCategory =
  | 'Electricity'
  | 'Mobile'
  | 'Internet'
  | 'Rent'
  | 'Loan'
  | 'Insurance'
  | 'Subscription'
  | 'Custom';

export type InsuranceFrequency = 'monthly' | 'quarterly' | 'half-yearly' | 'yearly' | 'single';
export type PolicyStatus = 'active' | 'lapsed' | 'matured' | 'cancelled';
export type PolicyType = 'Term' | 'Endowment' | 'ULIP' | 'Money-back' | 'Whole life' | 'Other';

export type GoalPriority = 'high' | 'medium' | 'low';
export type AccountType = 'Asset' | 'Liability';
export type EmergencyTargetMonths = 3 | 6 | 12;
export type EmergencyTxType = 'contribution' | 'withdrawal';
export type DebtStrategy = 'snowball' | 'avalanche';

export type PageId =
  | 'dashboard'
  | 'transactions'
  | 'budget'
  | 'envelopes'
  | 'income'
  | 'accounts'
  | 'bills'
  | 'goals'
  | 'emergency'
  | 'debt'
  | 'calendar'
  | 'sip'
  | 'insurance'
  | 'reports'
  | 'settings';

export type NotificationKind =
  | 'bill-due'
  | 'bill-today'
  | 'bill-overdue'
  | 'premium-due'
  | 'renewal-due'
  | 'test'
  | 'system';

export interface Transaction {
  id: string;
  title: string;
  type: TransactionType;
  amount: number;
  /** YYYY-MM-DD (local calendar date). */
  date: string;
  category: string;
  note?: string;
  isDemo?: boolean;
}

export interface Budget {
  id: string;
  /** YYYY-MM */
  month: string;
  category: string;
  limit: number;
  isDemo?: boolean;
}

export interface Envelope {
  id: string;
  /** Envelope name, e.g. "Groceries". Kept as `category` for legacy compatibility. */
  category: string;
  amount: number;
  used: number;
  isDemo?: boolean;
}

export interface Paycheck {
  id: string;
  source: string;
  amount: number;
  date: string;
  isDemo?: boolean;
}

export interface Bill {
  id: string;
  name: string;
  amount: number;
  /** Next due date, YYYY-MM-DD. */
  due: string;
  category: BillCategory | string;
  frequency: BillFrequency;
  status: BillStatus;
  /** Days before the due date to start reminding. Falls back to the global lead time. */
  reminderDays?: number | null;
  lastPaidDate?: string | null;
  notes?: string;
  isDemo?: boolean;
}

export interface Goal {
  id: string;
  name: string;
  target: number;
  saved: number;
  targetDate?: string | null;
  priority?: GoalPriority;
  note?: string;
  isDemo?: boolean;
}

export interface Debt {
  id: string;
  name: string;
  balance: number;
  apr: number;
  minimum: number;
  isDemo?: boolean;
}

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  kind: string;
  balance: number;
  isDemo?: boolean;
}

export interface SipPlan {
  id: string;
  name: string;
  monthlyInvestment: number;
  annualReturn: number;
  years: number;
  stepUpPct: number;
  startDate?: string;
  isDemo?: boolean;
}

export interface InsurancePolicy {
  id: string;
  policyName: string;
  provider: string;
  policyNumber: string;
  policyType: PolicyType;
  premiumAmount: number;
  paymentFrequency: InsuranceFrequency;
  coverageAmount: number;
  nominee: string;
  startDate: string;
  renewalDate: string;
  status: PolicyStatus;
  notes?: string;
  isDemo?: boolean;
}

export interface CoveragePlan {
  age: number;
  annualIncome: number;
  dependents: number;
  replacementYears: number;
  futureGoals: number;
  finalExpenses: number;
  existingSavings: number;
  isDemo?: boolean;
}

export interface EmergencyFundSettings {
  monthlyEssentialExpenses: number;
  targetMonths: EmergencyTargetMonths;
  plannedMonthlyContribution: number;
  openingBalance: number;
  isDemo?: boolean;
}

export interface EmergencyTransaction {
  id: string;
  type: EmergencyTxType;
  amount: number;
  date: string;
  note?: string;
  isDemo?: boolean;
}

export interface NotificationItem {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string;
  /** ISO timestamp. */
  createdAt: string;
  read: boolean;
  page?: PageId;
  sourceId?: string;
  dedupeKey: string;
  isDemo?: boolean;
}

export interface NotificationSettings {
  /** How many days before a due date reminders begin (0–60). */
  leadDays: number;
  billReminders: boolean;
  premiumReminders: boolean;
  renewalReminders: boolean;
  browserEnabled: boolean;
  pushEnabled: boolean;
  /** Reminder keys already turned into notifications, so cleared history never reappears. */
  firedKeys: string[];
}

export interface UserSettings {
  currency: string;
  locale: string;
  theme: ThemeName;
  monthlyIncome: number;
  onboardingDone: boolean;
  debtStrategy: DebtStrategy;
}

export interface BloomState {
  version: 2;
  isDemo: boolean;
  displayName: string;
  settings: UserSettings;
  transactions: Transaction[];
  budgets: Budget[];
  envelopes: Envelope[];
  paychecks: Paycheck[];
  bills: Bill[];
  goals: Goal[];
  debts: Debt[];
  accounts: Account[];
  sipPlans: SipPlan[];
  policies: InsurancePolicy[];
  coverage: CoveragePlan;
  emergency: EmergencyFundSettings;
  emergencyTransactions: EmergencyTransaction[];
  notifications: NotificationItem[];
  notificationSettings: NotificationSettings;
}

export type CollectionKey =
  | 'transactions'
  | 'budgets'
  | 'envelopes'
  | 'paychecks'
  | 'bills'
  | 'goals'
  | 'debts'
  | 'accounts'
  | 'sipPlans'
  | 'policies'
  | 'emergencyTransactions'
  | 'notifications';

export type ActionResult = { ok: true } | { ok: false; error: string };

export const APP_NAME = 'Bloom';
export const APP_TAGLINE = 'Smart Budget Planner';
export const APP_VERSION = '2.0.0';
export const STATE_VERSION = 2 as const;

/** Local-storage key used by the original single-file Bloom demo. Read-only for this app. */
export const LEGACY_STORAGE_KEY = 'bloom-budget-data';
/** Local-storage key for the device-only preview mode (and offline cache of nothing else). */
export const DEVICE_STATE_KEY = 'bloom-device-state-v1';
/** Cached theme so the next page load paints in the right palette before React boots. */
export const THEME_CACHE_KEY = 'bloom-theme';
