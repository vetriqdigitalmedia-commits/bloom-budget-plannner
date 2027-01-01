import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  Account,
  Bill,
  BillFrequency,
  BloomState,
  Budget,
  CollectionKey,
  CoveragePlan,
  Debt,
  EmergencyFundSettings,
  EmergencyTransaction,
  Envelope,
  Goal,
  InsuranceFrequency,
  InsurancePolicy,
  NotificationItem,
  NotificationKind,
  NotificationSettings,
  Paycheck,
  PolicyStatus,
  PolicyType,
  SipPlan,
  ThemeName,
  Transaction,
  UserSettings,
  GoalPriority,
} from '../types';
import { BILL_FREQUENCIES, INSURANCE_FREQUENCIES, LIMITS, POLICY_STATUSES, POLICY_TYPES, THEMES } from './constants';
import {
  createEmptyState,
  defaultCoverage,
  defaultEmergency,
  defaultNotificationSettings,
  defaultSettings,
  normalizeCoverage,
  normalizeEmergency,
  normalizeNotificationSettings,
  normalizeUserSettings,
} from './state';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = Record<string, any>;

const COLLECTION_KEYS: CollectionKey[] = [
  'transactions',
  'budgets',
  'envelopes',
  'paychecks',
  'bills',
  'goals',
  'debts',
  'accounts',
  'sipPlans',
  'policies',
  'emergencyTransactions',
  'notifications',
];

interface CollectionSpec {
  table: string;
  toRow: (item: any, userId: string) => Row;
  fromRow: (row: Row) => any;
}

const s = (value: unknown): string => (value === null || value === undefined ? '' : String(value));
const n = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};
const maybe = (value: unknown): string | null => (value === null || value === undefined || value === '' ? null : String(value));
const optional = (value: unknown): string | undefined => (value === null || value === undefined || value === '' ? undefined : String(value));
const flag = (value: unknown): true | undefined => (value === true ? true : undefined);

/** Column shapes must stay in sync with supabase/schema.sql. */
export const COLLECTION_SPECS: Record<CollectionKey, CollectionSpec> = {
  transactions: {
    table: 'transactions',
    toRow: (t: Transaction, userId) => ({
      id: t.id,
      user_id: userId,
      title: t.title,
      type: t.type,
      amount: t.amount,
      date: t.date,
      category: t.category,
      note: t.note ?? null,
      is_demo: t.isDemo === true,
    }),
    fromRow: (r): Transaction => ({
      id: s(r.id),
      title: s(r.title),
      type: r.type === 'income' ? 'income' : 'expense',
      amount: n(r.amount),
      date: s(r.date).slice(0, 10),
      category: s(r.category) || 'Other',
      note: optional(r.note),
      isDemo: flag(r.is_demo),
    }),
  },
  budgets: {
    table: 'budgets',
    toRow: (b: Budget, userId) => ({
      id: b.id,
      user_id: userId,
      month: b.month,
      category: b.category,
      limit_amount: b.limit,
      is_demo: b.isDemo === true,
    }),
    fromRow: (r): Budget => ({
      id: s(r.id),
      month: s(r.month).slice(0, 7),
      category: s(r.category),
      limit: n(r.limit_amount),
      isDemo: flag(r.is_demo),
    }),
  },
  envelopes: {
    table: 'envelopes',
    toRow: (e: Envelope, userId) => ({
      id: e.id,
      user_id: userId,
      name: e.category,
      allocated_amount: e.amount,
      used_amount: e.used,
      is_demo: e.isDemo === true,
    }),
    fromRow: (r): Envelope => ({
      id: s(r.id),
      category: s(r.name),
      amount: n(r.allocated_amount),
      used: n(r.used_amount),
      isDemo: flag(r.is_demo),
    }),
  },
  paychecks: {
    table: 'paychecks',
    toRow: (p: Paycheck, userId) => ({
      id: p.id,
      user_id: userId,
      source: p.source,
      amount: p.amount,
      date: p.date,
      is_demo: p.isDemo === true,
    }),
    fromRow: (r): Paycheck => ({
      id: s(r.id),
      source: s(r.source),
      amount: n(r.amount),
      date: s(r.date).slice(0, 10),
      isDemo: flag(r.is_demo),
    }),
  },
  bills: {
    table: 'bills',
    toRow: (b: Bill, userId) => ({
      id: b.id,
      user_id: userId,
      name: b.name,
      category: b.category,
      amount: b.amount,
      due_date: b.due,
      frequency: b.frequency,
      status: b.status,
      reminder_days: typeof b.reminderDays === 'number' ? b.reminderDays : null,
      last_paid_date: b.lastPaidDate ?? null,
      notes: b.notes ?? null,
      is_demo: b.isDemo === true,
    }),
    fromRow: (r): Bill => ({
      id: s(r.id),
      name: s(r.name),
      category: s(r.category) || 'Custom',
      amount: n(r.amount),
      due: s(r.due_date).slice(0, 10),
      frequency: (BILL_FREQUENCIES.some((f) => f.value === r.frequency) ? r.frequency : 'one-time') as BillFrequency,
      status: r.status === 'paid' ? 'paid' : 'unpaid',
      reminderDays: r.reminder_days === null || r.reminder_days === undefined ? undefined : n(r.reminder_days),
      lastPaidDate: maybe(r.last_paid_date),
      notes: optional(r.notes),
      isDemo: flag(r.is_demo),
    }),
  },
  goals: {
    table: 'goals',
    toRow: (g: Goal, userId) => ({
      id: g.id,
      user_id: userId,
      name: g.name,
      target_amount: g.target,
      saved_amount: g.saved,
      target_date: g.targetDate ?? null,
      priority: g.priority ?? 'medium',
      note: g.note ?? null,
      is_demo: g.isDemo === true,
    }),
    fromRow: (r): Goal => ({
      id: s(r.id),
      name: s(r.name),
      target: n(r.target_amount),
      saved: n(r.saved_amount),
      targetDate: maybe(r.target_date),
      priority: (['high', 'medium', 'low'].includes(r.priority) ? r.priority : 'medium') as GoalPriority,
      note: optional(r.note),
      isDemo: flag(r.is_demo),
    }),
  },
  debts: {
    table: 'debts',
    toRow: (d: Debt, userId) => ({
      id: d.id,
      user_id: userId,
      name: d.name,
      balance: d.balance,
      apr: d.apr,
      minimum_payment: d.minimum,
      is_demo: d.isDemo === true,
    }),
    fromRow: (r): Debt => ({
      id: s(r.id),
      name: s(r.name),
      balance: n(r.balance),
      apr: n(r.apr),
      minimum: n(r.minimum_payment),
      isDemo: flag(r.is_demo),
    }),
  },
  accounts: {
    table: 'accounts',
    toRow: (a: Account, userId) => ({
      id: a.id,
      user_id: userId,
      name: a.name,
      type: a.type,
      kind: a.kind,
      balance: a.balance,
      is_demo: a.isDemo === true,
    }),
    fromRow: (r): Account => ({
      id: s(r.id),
      name: s(r.name),
      type: r.type === 'Liability' ? 'Liability' : 'Asset',
      kind: s(r.kind) || 'Other',
      balance: n(r.balance),
      isDemo: flag(r.is_demo),
    }),
  },
  sipPlans: {
    table: 'sip_plans',
    toRow: (p: SipPlan, userId) => ({
      id: p.id,
      user_id: userId,
      name: p.name,
      monthly_investment: p.monthlyInvestment,
      annual_return: p.annualReturn,
      duration_years: p.years,
      step_up_pct: p.stepUpPct,
      start_date: p.startDate ?? null,
      is_demo: p.isDemo === true,
    }),
    fromRow: (r): SipPlan => ({
      id: s(r.id),
      name: s(r.name),
      monthlyInvestment: n(r.monthly_investment),
      annualReturn: n(r.annual_return),
      years: Math.round(n(r.duration_years)) || 1,
      stepUpPct: n(r.step_up_pct),
      startDate: maybe(r.start_date) ?? undefined,
      isDemo: flag(r.is_demo),
    }),
  },
  policies: {
    table: 'insurance_policies',
    toRow: (p: InsurancePolicy, userId) => ({
      id: p.id,
      user_id: userId,
      policy_name: p.policyName,
      provider: p.provider,
      policy_number: p.policyNumber,
      policy_type: p.policyType,
      premium_amount: p.premiumAmount,
      payment_frequency: p.paymentFrequency,
      coverage_amount: p.coverageAmount,
      nominee: p.nominee,
      start_date: p.startDate,
      renewal_date: p.renewalDate,
      status: p.status,
      notes: p.notes ?? null,
      is_demo: p.isDemo === true,
    }),
    fromRow: (r): InsurancePolicy => ({
      id: s(r.id),
      policyName: s(r.policy_name),
      provider: s(r.provider),
      policyNumber: s(r.policy_number),
      policyType: (POLICY_TYPES.includes(r.policy_type) ? r.policy_type : 'Term') as PolicyType,
      premiumAmount: n(r.premium_amount),
      paymentFrequency: (INSURANCE_FREQUENCIES.some((f) => f.value === r.payment_frequency)
        ? r.payment_frequency
        : 'yearly') as InsuranceFrequency,
      coverageAmount: n(r.coverage_amount),
      nominee: s(r.nominee),
      startDate: s(r.start_date).slice(0, 10),
      renewalDate: s(r.renewal_date).slice(0, 10),
      status: (POLICY_STATUSES.some((x) => x.value === r.status) ? r.status : 'active') as PolicyStatus,
      notes: optional(r.notes),
      isDemo: flag(r.is_demo),
    }),
  },
  emergencyTransactions: {
    table: 'emergency_transactions',
    toRow: (t: EmergencyTransaction, userId) => ({
      id: t.id,
      user_id: userId,
      type: t.type,
      amount: t.amount,
      date: t.date,
      note: t.note ?? null,
      is_demo: t.isDemo === true,
    }),
    fromRow: (r): EmergencyTransaction => ({
      id: s(r.id),
      type: r.type === 'withdrawal' ? 'withdrawal' : 'contribution',
      amount: n(r.amount),
      date: s(r.date).slice(0, 10),
      note: optional(r.note),
      isDemo: flag(r.is_demo),
    }),
  },
  notifications: {
    table: 'notifications',
    toRow: (item: NotificationItem, userId) => ({
      id: item.id,
      user_id: userId,
      kind: item.kind,
      title: item.title,
      body: item.body,
      created_at: item.createdAt,
      read: item.read,
      page: item.page ?? null,
      source_id: item.sourceId ?? null,
      dedupe_key: item.dedupeKey,
      is_demo: item.isDemo === true,
    }),
    fromRow: (r): NotificationItem => ({
      id: s(r.id),
      kind: s(r.kind) as NotificationKind,
      title: s(r.title),
      body: s(r.body),
      createdAt: s(r.created_at),
      read: r.read === true,
      page: (optional(r.page) as NotificationItem['page']) ?? undefined,
      sourceId: optional(r.source_id),
      dedupeKey: s(r.dedupe_key),
      isDemo: flag(r.is_demo),
    }),
  },
};

/* ------------------------------------------------------------------ */
/* Singletons                                                          */
/* ------------------------------------------------------------------ */

export interface SettingsEntity {
  settings: UserSettings;
  isDemo: boolean;
}

export interface SingletonEntities {
  settings: SettingsEntity;
  profile: string;
  coverage: CoveragePlan;
  emergency: EmergencyFundSettings;
  notificationSettings: NotificationSettings;
}

export type SingletonKey = keyof SingletonEntities;

interface SingletonSpec<K extends SingletonKey> {
  table: string;
  toRow: (entity: SingletonEntities[K], userId: string) => Row;
  fromRow: (row: Row) => SingletonEntities[K];
}

export const SINGLETON_SPECS: { [K in SingletonKey]: SingletonSpec<K> } = {
  settings: {
    table: 'user_settings',
    toRow: (entity, userId) => ({
      user_id: userId,
      currency: entity.settings.currency,
      locale: entity.settings.locale,
      theme: entity.settings.theme,
      monthly_income: entity.settings.monthlyIncome,
      onboarding_done: entity.settings.onboardingDone,
      debt_strategy: entity.settings.debtStrategy,
      is_demo: entity.isDemo,
    }),
    fromRow: (row) => ({
      settings: normalizeUserSettings({
        currency: row.currency,
        locale: row.locale,
        theme: THEMES.some((t) => t.value === row.theme) ? (row.theme as ThemeName) : 'emerald',
        monthlyIncome: row.monthly_income,
        onboardingDone: row.onboarding_done,
        debtStrategy: row.debt_strategy,
      }),
      isDemo: row.is_demo === true,
    }),
  },
  profile: {
    table: 'profiles',
    toRow: (displayName, userId) => ({
      user_id: userId,
      display_name: displayName.slice(0, 60),
    }),
    fromRow: (row) => s(row.display_name),
  },
  coverage: {
    table: 'coverage_plans',
    toRow: (entity, userId) => ({
      user_id: userId,
      age: entity.age,
      annual_income: entity.annualIncome,
      dependents: entity.dependents,
      replacement_years: entity.replacementYears,
      future_goals: entity.futureGoals,
      final_expenses: entity.finalExpenses,
      existing_savings: entity.existingSavings,
      is_demo: entity.isDemo === true,
    }),
    fromRow: (row) =>
      normalizeCoverage({
        age: row.age,
        annualIncome: row.annual_income,
        dependents: row.dependents,
        replacementYears: row.replacement_years,
        futureGoals: row.future_goals,
        finalExpenses: row.final_expenses,
        existingSavings: row.existing_savings,
        isDemo: row.is_demo === true,
      }),
  },
  emergency: {
    table: 'emergency_funds',
    toRow: (entity, userId) => ({
      user_id: userId,
      monthly_essential_expenses: entity.monthlyEssentialExpenses,
      target_months: entity.targetMonths,
      planned_monthly_contribution: entity.plannedMonthlyContribution,
      opening_balance: entity.openingBalance,
      is_demo: entity.isDemo === true,
    }),
    fromRow: (row) =>
      normalizeEmergency({
        monthlyEssentialExpenses: row.monthly_essential_expenses,
        targetMonths: row.target_months,
        plannedMonthlyContribution: row.planned_monthly_contribution,
        openingBalance: row.opening_balance,
        isDemo: row.is_demo === true,
      }),
  },
  notificationSettings: {
    table: 'notification_settings',
    toRow: (entity, userId) => ({
      user_id: userId,
      lead_days: entity.leadDays,
      bill_reminders: entity.billReminders,
      premium_reminders: entity.premiumReminders,
      renewal_reminders: entity.renewalReminders,
      browser_enabled: entity.browserEnabled,
      push_enabled: entity.pushEnabled,
      fired_keys: entity.firedKeys,
    }),
    fromRow: (row) =>
      normalizeNotificationSettings({
        leadDays: row.lead_days,
        billReminders: row.bill_reminders,
        premiumReminders: row.premium_reminders,
        renewalReminders: row.renewal_reminders,
        browserEnabled: row.browser_enabled,
        pushEnabled: row.push_enabled,
        firedKeys: row.fired_keys,
      }),
  },
};

const SINGLETON_KEYS: SingletonKey[] = ['settings', 'profile', 'coverage', 'emergency', 'notificationSettings'];

export function getSingleton<K extends SingletonKey>(state: BloomState, key: K): SingletonEntities[K] {
  switch (key) {
    case 'settings':
      return { settings: state.settings, isDemo: state.isDemo } as SingletonEntities[K];
    case 'profile':
      return state.displayName as SingletonEntities[K];
    case 'coverage':
      return state.coverage as SingletonEntities[K];
    case 'emergency':
      return state.emergency as SingletonEntities[K];
    case 'notificationSettings':
      return state.notificationSettings as SingletonEntities[K];
  }
}

/* ------------------------------------------------------------------ */
/* Snapshot                                                            */
/* ------------------------------------------------------------------ */

export type CollectionSnapshot = Record<string, string>;
export interface SyncedSnapshot {
  collections: Record<CollectionKey, CollectionSnapshot>;
  singletons: Record<SingletonKey, string | null>;
}

export function emptySnapshot(): SyncedSnapshot {
  const collections = {} as Record<CollectionKey, CollectionSnapshot>;
  for (const key of COLLECTION_KEYS) collections[key] = {};
  return {
    collections,
    singletons: { settings: null, profile: null, coverage: null, emergency: null, notificationSettings: null },
  };
}

export function getCollectionItems(state: BloomState, key: CollectionKey): { id: string }[] {
  return (state as unknown as Record<CollectionKey, { id: string }[]>)[key];
}

function setCollectionItems(state: BloomState, key: CollectionKey, items: unknown[]): void {
  (state as unknown as Record<string, unknown>)[key] = items;
}

/* ------------------------------------------------------------------ */
/* Load                                                                */
/* ------------------------------------------------------------------ */

export interface WorkspaceLoad {
  state: BloomState;
  snapshot: SyncedSnapshot;
}

/**
 * Loads the signed-in user's complete workspace. RLS guarantees the database
 * only returns rows where user_id = auth.uid(), and every query also filters by
 * user id explicitly.
 */
export async function loadWorkspace(client: SupabaseClient, userId: string, email?: string | null): Promise<WorkspaceLoad> {
  const [collectionResults, singletonResults] = await Promise.all([
    Promise.all(
      COLLECTION_KEYS.map(async (key) => {
        const spec = COLLECTION_SPECS[key];
        let query = client.from(spec.table).select('*').eq('user_id', userId);
        if (key === 'notifications') {
          query = query.order('created_at', { ascending: false }).limit(300);
        }
        const { data, error } = await query;
        if (error) throw new Error(`${spec.table}: ${error.message}`);
        return { key, rows: (data ?? []) as Row[] };
      }),
    ),
    Promise.all(
      SINGLETON_KEYS.map(async (key) => {
        const spec = SINGLETON_SPECS[key];
        const { data, error } = await client.from(spec.table).select('*').eq('user_id', userId).maybeSingle();
        if (error) throw new Error(`${spec.table}: ${error.message}`);
        return { key, row: (data ?? null) as Row | null };
      }),
    ),
  ]);

  const snapshot = emptySnapshot();
  const state = createEmptyState();

  for (const { key, rows } of collectionResults) {
    const spec = COLLECTION_SPECS[key];
    const items: any[] = [];
    const map: CollectionSnapshot = {};
    for (const row of rows) {
      const entity = spec.fromRow(row);
      items.push(entity);
      map[entity.id] = JSON.stringify(spec.toRow(entity, userId));
    }
    setCollectionItems(state, key, items);
    snapshot.collections[key] = map;
  }
  // Newest notifications first, matching the in-app history.
  state.notifications.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  for (const { key, row } of singletonResults) {
    if (!row) continue;
    const spec = SINGLETON_SPECS[key];
    const entity = (spec as SingletonSpec<SingletonKey>).fromRow(row);
    snapshot.singletons[key] = JSON.stringify((spec as SingletonSpec<SingletonKey>).toRow(entity, userId));
    switch (key) {
      case 'settings': {
        const value = entity as SettingsEntity;
        state.settings = { ...value.settings };
        state.isDemo = value.isDemo;
        break;
      }
      case 'profile':
        state.displayName = (entity as string) || '';
        break;
      case 'coverage':
        state.coverage = entity as CoveragePlan;
        break;
      case 'emergency':
        state.emergency = entity as EmergencyFundSettings;
        break;
      case 'notificationSettings':
        state.notificationSettings = entity as NotificationSettings;
        break;
    }
  }

  // Missing defaults for first-time rows.
  if (!snapshot.singletons.coverage) state.coverage = defaultCoverage();
  if (!snapshot.singletons.emergency) state.emergency = defaultEmergency();
  if (!snapshot.singletons.notificationSettings) state.notificationSettings = defaultNotificationSettings();
  if (!snapshot.singletons.settings) {
    state.settings = defaultSettings();
    state.isDemo = false;
  }
  if (!state.displayName && email) state.displayName = email.split('@')[0].slice(0, 60);

  return { state, snapshot };
}

/* ------------------------------------------------------------------ */
/* Diff sync                                                           */
/* ------------------------------------------------------------------ */

export interface SyncOutcome {
  snapshot: SyncedSnapshot;
  changed: number;
  errors: string[];
}

const UPSERT_CHUNK = 150;
const DELETE_CHUNK = 100;

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) chunks.push(items.slice(index, index + size));
  return chunks;
}

/**
 * Pushes only what changed since the last successful sync, table by table.
 * Deletes run before upserts so replacing a record (for example deleting a
 * budget and re-adding the same category) never trips a unique constraint.
 * The returned snapshot reflects only what the database accepted; anything
 * that failed stays pending and is retried on the next sync.
 */
export async function syncWorkspace(
  client: SupabaseClient,
  userId: string,
  state: BloomState,
  previous: SyncedSnapshot,
): Promise<SyncOutcome> {
  const next: SyncedSnapshot = {
    collections: { ...previous.collections },
    singletons: { ...previous.singletons },
  };
  const errors: string[] = [];
  let changed = 0;

  for (const key of COLLECTION_KEYS) {
    const spec = COLLECTION_SPECS[key];
    const items = getCollectionItems(state, key) as any[];
    const before = previous.collections[key] ?? {};
    const desired: CollectionSnapshot = {};
    const toUpsert: Row[] = [];
    let maxUpdatedAt: string | null = null;

    for (const item of items) {
      const row = spec.toRow(item, userId);
      const json = JSON.stringify(row);
      desired[item.id] = json;
      if (before[item.id] !== json) {
        toUpsert.push(row);
        const stamp = row.updated_at ?? row.created_at;
        if (typeof stamp === 'string' && (!maxUpdatedAt || stamp > maxUpdatedAt)) maxUpdatedAt = stamp;
      }
    }
    const toDelete = Object.keys(before).filter((id) => !(id in desired));

    try {
      for (const batch of chunk(toDelete, DELETE_CHUNK)) {
        const { error } = await client.from(spec.table).delete().eq('user_id', userId).in('id', batch);
        if (error) throw new Error(error.message);
      }
      for (const batch of chunk(toUpsert, UPSERT_CHUNK)) {
        const { error } = await client.from(spec.table).upsert(batch, { onConflict: 'user_id,id' });
        if (error) throw new Error(error.message);
      }
      next.collections[key] = desired;
      changed += toUpsert.length + toDelete.length;
    } catch (error) {
      errors.push(`${spec.table}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  for (const key of SINGLETON_KEYS) {
    const spec = SINGLETON_SPECS[key] as SingletonSpec<SingletonKey>;
    const row = spec.toRow(getSingleton(state, key), userId);
    const json = JSON.stringify(row);
    if (previous.singletons[key] === json) continue;
    try {
      const { error } = await client.from(spec.table).upsert(row, { onConflict: 'user_id' });
      if (error) throw new Error(error.message);
      next.singletons[key] = json;
      changed += 1;
    } catch (error) {
      errors.push(`${spec.table}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  return { snapshot: next, changed, errors };
}

/**
 * Clears every workspace row for a user via RLS-scoped deletes. The auth account
 * stays; the user's sign-in and email are managed separately by Supabase Auth.
 * The next sync recreates the default settings rows.
 */
export async function eraseWorkspace(client: SupabaseClient, userId: string): Promise<string[]> {
  const errors: string[] = [];
  const tables = [
    ...COLLECTION_KEYS.map((key) => COLLECTION_SPECS[key].table),
    ...SINGLETON_KEYS.map((key) => SINGLETON_SPECS[key].table),
    'push_subscriptions',
  ];
  for (const table of tables) {
    const { error } = await client.from(table).delete().eq('user_id', userId);
    if (error) errors.push(`${table}: ${error.message}`);
  }
  return errors;
}

export const CLOUD_LIMITS = LIMITS;
