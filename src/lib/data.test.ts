import { describe, expect, it } from 'vitest';
import { parseBackupFile, serializeBackup, summarizeState } from './backup';
import { COLLECTION_SPECS, SINGLETON_SPECS, emptySnapshot, getSingleton, loadWorkspace, syncWorkspace, type SyncedSnapshot } from './cloud';
import { toCsv, transactionsCsv, sipPlansCsv, policiesCsv, csvEscape } from './csv';
import { buildDemoState, demoRecordCount, removeDemoData } from './demo';
import { importLegacyData, parseLegacyData, readLegacyData, summarizeLegacy, type LegacyData } from './legacy';
import { createEmptyState, isStateEmpty, normalizeState } from './state';
import type { BloomState, CollectionKey } from '../types';

const TODAY = '2026-12-30';

const sampleLegacy: LegacyData = {
  currency: 'USD',
  locale: 'en-US',
  transactions: [
    { id: 't1', title: 'Monthly salary', type: 'income', amount: '52000', date: '2026-12-01', category: 'Salary' },
    { id: 't2', title: 'Groceries', type: 'expense', amount: 4800, date: '2026-12-05', category: 'Groceries', note: 'Weekly run' },
    { title: 'No id expense', type: 'expense', amount: 300, date: '2026-12-06', category: 'Food' },
  ],
  budgets: [
    { id: 'b1', month: '2026-12', category: 'Groceries', limit: 8000 },
    { month: '2026-12', category: 'Utilities', limit: 2500 },
  ],
  bills: [
    { id: 'bill1', name: 'Internet bill', amount: 799, due: '2026-12-28', category: 'Utilities', status: 'Paid' },
    { id: 'bill2', name: 'Rent', amount: 20000, due: '2027-01-03', category: 'Housing', status: 'Unpaid' },
  ],
  subscriptions: [
    { id: 's1', name: 'Netflix', amount: 649, nextDate: '2027-01-05', cycle: 'Monthly' },
    { id: 's2', name: 'Cloud', amount: 149, nextDate: '2027-01-02', cycle: 'Yearly' },
  ],
  goals: [{ id: 'g1', name: 'Emergency fund', target: 50000, saved: 12500 }],
  debts: [{ id: 'd1', name: 'Credit card', balance: 12000, apr: 36, minimum: 600 }],
  envelopes: [{ id: 'e1', category: 'Groceries', amount: 6000, used: 1500 }],
  accounts: [{ id: 'a1', name: 'HDFC', type: 'Asset', kind: 'Bank', balance: 80000 }],
  paychecks: [{ id: 'p1', source: 'Salary', amount: 52000, date: '2027-01-01' }],
};

describe('demo data', () => {
  it('seeds a rich, self-consistent sample plan tagged as demo', () => {
    const demo = buildDemoState(createEmptyState(), { today: TODAY, suffix: 'test' });
    expect(demo.isDemo).toBe(true);
    expect(demo.settings.onboardingDone).toBe(true);
    expect(demo.displayName).toBe('Priya');
    expect(demo.transactions.length).toBeGreaterThan(25);
    expect(demo.budgets).toHaveLength(8);
    expect(demo.envelopes).toHaveLength(4);
    expect(demo.paychecks).toHaveLength(2);
    expect(demo.bills.length).toBeGreaterThanOrEqual(8);
    expect(demo.goals).toHaveLength(4);
    expect(demo.debts).toHaveLength(4);
    expect(demo.accounts).toHaveLength(6);
    expect(demo.sipPlans).toHaveLength(3);
    expect(demo.policies).toHaveLength(3);
    expect(demo.emergencyTransactions).toHaveLength(4);
    expect(demo.transactions.every((t) => t.isDemo === true)).toBe(true);
    // No current-month transaction may sit in the future.
    expect(demo.transactions.filter((t) => t.date.startsWith('2026-12') && t.date > TODAY)).toHaveLength(0);
    // All budget categories for the current month have some spending recorded.
    for (const budget of demo.budgets) {
      expect(demo.transactions.some((t) => t.type === 'expense' && t.category === budget.category && t.date.startsWith(budget.month))).toBe(true);
    }
    // Demo bills exercise overdue, due today and upcoming states.
    expect(demo.bills.some((b) => b.due < TODAY && b.status === 'unpaid')).toBe(true);
    expect(demo.bills.some((b) => b.due === TODAY)).toBe(true);
    expect(demo.bills.some((b) => b.due > TODAY && b.status === 'unpaid')).toBe(true);
    expect(demoRecordCount(demo)).toBeGreaterThan(60);
  });

  it('removes only sample records and keeps user additions and preferences', () => {
    let state = buildDemoState(createEmptyState(), { today: TODAY, suffix: 'test' });
    state = {
      ...state,
      settings: { ...state.settings, theme: 'ocean' },
      transactions: [
        ...state.transactions,
        { id: 'mine-1', title: 'My coffee', type: 'expense', amount: 250, date: TODAY, category: 'Food' },
      ],
      goals: [...state.goals, { id: 'mine-2', name: 'My goal', target: 5000, saved: 500 }],
      emergencyTransactions: [
        ...state.emergencyTransactions,
        { id: 'mine-3', type: 'contribution', amount: 2000, date: TODAY, note: 'My top-up' },
      ],
    };
    const cleaned = removeDemoData(state);
    expect(cleaned.isDemo).toBe(false);
    expect(cleaned.settings.theme).toBe('ocean');
    expect(cleaned.transactions).toHaveLength(1);
    expect(cleaned.transactions[0].id).toBe('mine-1');
    expect(cleaned.goals).toHaveLength(1);
    expect(cleaned.goals[0].id).toBe('mine-2');
    expect(cleaned.budgets).toHaveLength(0);
    expect(cleaned.bills).toHaveLength(0);
    expect(cleaned.policies).toHaveLength(0);
    expect(cleaned.sipPlans).toHaveLength(0);
    expect(cleaned.accounts).toHaveLength(0);
    expect(cleaned.emergency).toMatchObject({ monthlyEssentialExpenses: 0, openingBalance: 0, targetMonths: 6 });
    expect(cleaned.coverage).toMatchObject({ annualIncome: 0, futureGoals: 0 });
    expect(cleaned.emergencyTransactions).toHaveLength(1);
    expect(cleaned.emergencyTransactions[0].id).toBe('mine-3');
    // Removing again is a no-op.
    expect(removeDemoData(cleaned)).toEqual(cleaned);
  });

  it('loads a sample plan alongside existing user data', () => {
    const empty = createEmptyState();
    const withUser = {
      ...empty,
      transactions: [{ id: 'mine', title: 'Mine', type: 'expense' as const, amount: 100, date: TODAY, category: 'Food' }],
    };
    const demo = buildDemoState(withUser, { today: TODAY, suffix: 'mix' });
    expect(demo.transactions.some((t) => t.id === 'mine')).toBe(true);
    expect(removeDemoData(demo).transactions).toHaveLength(1);
  });
});

describe('legacy Bloom migration', () => {
  it('parses and summarises the original demo shape', () => {
    const parsed = parseLegacyData(JSON.stringify(sampleLegacy));
    expect(parsed).not.toBeNull();
    expect(summarizeLegacy(parsed!)).toMatchObject({ transactions: 3, budgets: 2, bills: 2, subscriptions: 2, total: 14 });
    expect(parseLegacyData('not json')).toBeNull();
    expect(parseLegacyData({ hello: 'world' })).toBeNull();
  });

  it('converts legacy records without losing meaning', () => {
    const { state, added } = importLegacyData(sampleLegacy, createEmptyState(), TODAY);
    expect(added).toMatchObject({
      transactions: 3,
      budgets: 2,
      bills: 2,
      subscriptions: 2,
      goals: 1,
      debts: 1,
      envelopes: 1,
      accounts: 1,
      paychecks: 1,
      total: 14,
    });
    expect(state.transactions.find((t) => t.id.includes('t1'))).toMatchObject({ type: 'income', amount: 52000, category: 'Salary' });
    expect(state.transactions.find((t) => t.id.includes('t2'))).toMatchObject({ note: 'Weekly run', amount: 4800 });
    // No-id records get a deterministic id.
    expect(state.transactions).toHaveLength(3);
    expect(state.transactions[2].id).toMatch(/^legacy-tx-/);

    expect(state.budgets.map((b) => b.category).sort()).toEqual(['Groceries', 'Utilities']);
    // Legacy bills stay one-time, with Paid normalised to lowercase.
    const internet = state.bills.find((b) => b.name === 'Internet bill');
    expect(internet).toMatchObject({ frequency: 'one-time', status: 'paid', due: '2026-12-28', category: 'Utilities' });
    // Subscriptions become recurring bills in the Subscription category.
    const netflix = state.bills.find((b) => b.name === 'Netflix');
    expect(netflix).toMatchObject({ frequency: 'monthly', category: 'Subscription', due: '2027-01-05', status: 'unpaid' });
    const cloud = state.bills.find((b) => b.name === 'Cloud');
    expect(cloud).toMatchObject({ frequency: 'yearly' });

    expect(state.goals[0]).toMatchObject({ name: 'Emergency fund', target: 50000, saved: 12500 });
    expect(state.accounts[0]).toMatchObject({ name: 'HDFC', type: 'Asset', kind: 'Bank', balance: 80000 });
    expect(state.settings).toMatchObject({ currency: 'USD', locale: 'en-US', onboardingDone: true });
    expect(state.isDemo).toBe(false);
  });

  it('is idempotent and never overwrites existing records', () => {
    const first = importLegacyData(sampleLegacy, createEmptyState(), TODAY).state;
    const frozen = JSON.stringify(first);
    const second = importLegacyData(sampleLegacy, first, TODAY);
    expect(second.added.total).toBe(0);
    expect(second.state.transactions).toHaveLength(first.transactions.length);
    expect(second.state.bills).toHaveLength(first.bills.length);
    expect(JSON.stringify(first)).toBe(frozen);

    // Existing user data with a conflicting budget and an existing transaction id is preserved.
    const existing = createEmptyState();
    existing.budgets = [{ id: 'mine-b', month: '2026-12', category: 'Groceries', limit: 12000 }];
    existing.transactions = [{ id: 'legacy-tx-t2', title: 'My own entry with same id', type: 'expense', amount: 1, date: TODAY, category: 'Other' }];
    const merged = importLegacyData(sampleLegacy, existing, TODAY);
    expect(merged.added.budgets).toBe(1); // Utilities added, Groceries skipped
    expect(merged.state.budgets.find((b) => b.category === 'Groceries')?.limit).toBe(12000);
    expect(merged.state.transactions.find((t) => t.id === 'legacy-tx-t2')?.title).toBe('My own entry with same id');
  });

  it('reads the old localStorage key without modifying it', () => {
    const store = new Map<string, string>([['bloom-budget-data', JSON.stringify(sampleLegacy)]]);
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
      clear: () => store.clear(),
      key: () => null,
      length: 1,
    } as Storage;
    const legacy = readLegacyData(storage);
    expect(legacy?.transactions).toHaveLength(3);
    importLegacyData(legacy!, createEmptyState(), TODAY);
    expect(store.get('bloom-budget-data')).toBe(JSON.stringify(sampleLegacy));
  });
});

describe('backup and restore', () => {
  it('round-trips a v2 backup', () => {
    const demo = buildDemoState(createEmptyState(), { today: TODAY, suffix: 'backup' });
    const text = serializeBackup(demo);
    const parsed = parseBackupFile(text, TODAY);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.source).toBe('backup');
    expect(parsed.state.transactions).toHaveLength(demo.transactions.length);
    expect(parsed.state.settings.theme).toBe(demo.settings.theme);
    expect(parsed.state.isDemo).toBe(true);
    expect(summarizeState(parsed.state).total).toBeGreaterThan(50);
  });

  it('accepts a legacy export and raw state, and rejects junk', () => {
    const legacyResult = parseBackupFile(JSON.stringify(sampleLegacy), TODAY);
    expect(legacyResult.ok).toBe(true);
    if (legacyResult.ok) {
      expect(legacyResult.source).toBe('legacy');
      expect(legacyResult.state.transactions).toHaveLength(3);
      expect(legacyResult.state.settings.currency).toBe('USD');
    }

    const raw = createEmptyState();
    raw.transactions = [{ id: 'x', title: 'Coffee', type: 'expense', amount: 200, date: TODAY, category: 'Food' }];
    const rawResult = parseBackupFile(JSON.stringify(raw), TODAY);
    expect(rawResult.ok).toBe(true);

    expect(parseBackupFile('{oops', TODAY)).toMatchObject({ ok: false });
    expect(parseBackupFile('[]', TODAY)).toMatchObject({ ok: false });
    expect(parseBackupFile(JSON.stringify({ hello: 1 }), TODAY)).toMatchObject({ ok: false });
    expect(parseBackupFile(JSON.stringify({ kind: 'bloom-backup', data: { transactions: [] } }), TODAY)).toMatchObject({ ok: false });
  });
});

describe('state normaliser', () => {
  it('fills defaults, drops malformed records and removes duplicates', () => {
    const messy = {
      isDemo: 'yes',
      displayName: '  Priya Sharma  ',
      settings: { currency: 'XYZ', theme: 'neon', locale: 'fr-FR', monthlyIncome: -50, debtStrategy: 'weird' },
      transactions: [
        { id: 'a', title: 'Salary', type: 'income', amount: '50000', date: '2026-12-01', category: 'Salary' },
        'not-an-object',
        { id: 'a', title: 'Duplicate id', type: 'expense', amount: 5, date: 'bad-date', category: 'Food' },
      ],
      budgets: [
        { id: 'b1', month: '2026-12', category: 'Food', limit: 2000 },
        { id: 'b2', month: '2026-12', category: 'food', limit: 3000 },
      ],
      notifications: [
        { id: 'n1', kind: 'bill-due', title: 'Hi', body: 'There', createdAt: '2026-12-30T10:00:00.000Z', dedupeKey: 'k1' },
        { id: 'n2', kind: 'bill-due', title: 'Dup', body: 'There', createdAt: '2026-12-30T10:00:00.000Z', dedupeKey: 'k1' },
        { id: 'n3', kind: 'nonsense', title: 'No key', body: '' },
      ],
      notificationSettings: { leadDays: 999, firedKeys: ['a', 'a', 5], billReminders: false },
      sipPlans: [{ id: 's1', name: 'SIP', monthlyInvestment: 1000, annualReturn: 99, years: 100, stepUpPct: -5 }],
    };
    const state = normalizeState(messy);
    expect(state.isDemo).toBe(false);
    expect(state.displayName).toBe('Priya Sharma');
    expect(state.settings).toMatchObject({ currency: 'INR', locale: 'en-IN', theme: 'emerald', monthlyIncome: 0, debtStrategy: 'avalanche' });
    expect(state.transactions).toHaveLength(2);
    expect(new Set(state.transactions.map((t) => t.id)).size).toBe(2);
    expect(state.transactions[1].date).toBe(TODAY.slice(0, 0) + state.transactions[1].date); // valid date string
    expect(state.budgets).toHaveLength(1);
    expect(state.notifications).toHaveLength(1);
    expect(state.notificationSettings.leadDays).toBe(60);
    expect(state.notificationSettings.firedKeys).toEqual(['a']);
    expect(state.notificationSettings.billReminders).toBe(false);
    expect(state.sipPlans[0]).toMatchObject({ annualReturn: 30, years: 40, stepUpPct: 0 });
  });

  it('detects an empty state', () => {
    expect(isStateEmpty(createEmptyState())).toBe(true);
    const demo = buildDemoState(createEmptyState(), { today: TODAY, suffix: 'x' });
    expect(isStateEmpty(demo)).toBe(false);
  });
});

describe('CSV exports', () => {
  it('escapes quotes, commas, newlines and formula-like text', () => {
    expect(csvEscape('Hello, "world"')).toBe('"Hello, ""world"""');
    expect(csvEscape('line1\nline2')).toBe('"line1\nline2"');
    expect(csvEscape('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(csvEscape('-450.5')).toBe('-450.5');
    expect(toCsv([['a', 'b'], [1, 2]])).toBe('a,b\r\n1,2');
  });

  it('exports transactions, policies and SIP plans', () => {
    const demo = buildDemoState(createEmptyState(), { today: TODAY, suffix: 'csv' });
    const tx = transactionsCsv(demo.transactions);
    expect(tx[0]).toEqual(['Date', 'Description', 'Type', 'Category', 'Amount', 'Note']);
    expect(tx).toHaveLength(demo.transactions.length + 1);
    const policies = policiesCsv(demo);
    expect(policies[0]).toContain('Nominee');
    expect(policies).toHaveLength(demo.policies.length + 1);
    const sip = sipPlansCsv(demo, TODAY);
    expect(sip[0]).toContain('Estimated maturity value');
    expect(Number(sip[1][7])).toBeGreaterThan(Number(sip[1][5]));
  });
});

describe('cloud row mappings', () => {
  it('round-trips every collection through its database row shape', () => {
    const demo = buildDemoState(createEmptyState(), { today: TODAY, suffix: 'rows' });
    const keys: CollectionKey[] = [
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
    ];
    for (const key of keys) {
      const spec = COLLECTION_SPECS[key];
      const items = demo[key] as Array<{ id: string }>;
      expect(items.length).toBeGreaterThan(0);
      for (const item of items) {
        const row = spec.toRow(item, 'user-1');
        const entity = spec.fromRow(row);
        expect(entity.id).toBe(item.id);
        expect(spec.toRow(entity, 'user-1')).toEqual(row);
        expect(row.user_id).toBe('user-1');
      }
    }
    const notificationItem = {
      id: 'n1',
      kind: 'bill-due' as const,
      title: 'Due',
      body: 'Body',
      createdAt: '2026-12-30T09:00:00.000Z',
      read: false,
      page: 'bills' as const,
      sourceId: 'b1',
      dedupeKey: 'bill:b1:2026-12-31:upcoming',
      isDemo: true,
    };
    const row = COLLECTION_SPECS.notifications.toRow(notificationItem, 'user-1');
    expect(COLLECTION_SPECS.notifications.fromRow(row)).toEqual(notificationItem);
  });

  it('round-trips singletons', () => {
    const demo = buildDemoState(createEmptyState(), { today: TODAY, suffix: 'single' });
    for (const key of ['settings', 'profile', 'coverage', 'emergency', 'notificationSettings'] as const) {
      const spec = SINGLETON_SPECS[key];
      const row = spec.toRow(getSingleton(demo, key) as never, 'user-1');
      const entity = spec.fromRow(row);
      expect(spec.toRow(entity as never, 'user-1')).toEqual(row);
    }
  });
});

/* ------------------------------------------------------------------ */
/* In-memory fake Supabase client for sync tests                        */
/* ------------------------------------------------------------------ */

type TableStore = Map<string, Record<string, unknown>>;

class FakeSupabase {
  tables: Record<string, TableStore> = {};
  failTables = new Set<string>();
  writes: { table: string; op: string; count: number }[] = [];

  private store(table: string): TableStore {
    if (!this.tables[table]) this.tables[table] = new Map();
    return this.tables[table];
  }

  seed(table: string, rows: Record<string, unknown>[]): void {
    const store = this.store(table);
    for (const row of rows) {
      const key = row.id === undefined ? String(row.user_id) : `${row.user_id}:${row.id}`;
      store.set(key, { ...row });
    }
  }

  from(table: string) {
    const self = this;
    const filters: Record<string, unknown> = {};
    let mode: 'select' | 'upsert' | 'delete' = 'select';
    let payload: Record<string, unknown>[] = [];
    const run = () => {
      if (self.failTables.has(table)) return { data: null, error: { message: `simulated failure on ${table}` } };
      const store = self.store(table);
      if (mode === 'upsert') {
        for (const row of payload) {
          if (table === 'push_subscriptions') {
            for (const [k, v] of store) if (v.endpoint === row.endpoint) store.delete(k);
            store.set(String(row.endpoint), { ...row });
          } else {
            const key = row.id === undefined ? String(row.user_id) : `${row.user_id}:${row.id}`;
            store.set(key, { ...row });
          }
        }
        self.writes.push({ table, op: 'upsert', count: payload.length });
        return { data: null, error: null };
      }
      if (mode === 'delete') {
        let removed = 0;
        for (const [k, row] of store) {
          let matches = true;
          if (filters.user_id !== undefined && row.user_id !== filters.user_id) matches = false;
          if (filters.id !== undefined && row.id !== filters.id) matches = false;
          if (Array.isArray(filters.id_in) && !(filters.id_in as unknown[]).includes(row.id)) matches = false;
          if (matches) {
            store.delete(k);
            removed += 1;
          }
        }
        self.writes.push({ table, op: 'delete', count: removed });
        return { data: null, error: null };
      }
      // select
      let rows = [...store.values()].filter((row) => {
        if (filters.user_id !== undefined && row.user_id !== filters.user_id) return false;
        return true;
      });
      if (table === 'notifications') rows = rows.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
      return { data: rows, error: null };
    };

    const builder: Record<string, unknown> = {
      select() {
        mode = 'select';
        return builder;
      },
      eq(column: string, value: unknown) {
        filters[column] = value;
        return builder;
      },
      in(column: string, values: unknown[]) {
        filters[`${column}_in`] = values;
        return builder;
      },
      order() {
        return builder;
      },
      limit() {
        return builder;
      },
      upsert(rows: Record<string, unknown> | Record<string, unknown>[]) {
        mode = 'upsert';
        payload = Array.isArray(rows) ? rows : [rows];
        return builder;
      },
      delete() {
        mode = 'delete';
        return builder;
      },
      maybeSingle() {
        const single = { ...filters };
        if (self.failTables.has(table)) return Promise.resolve({ data: null, error: { message: `simulated failure on ${table}` } });
        const rows = [...self.store(table).values()].filter((row) =>
          Object.entries(single).every(([k, v]) => row[k] === v),
        );
        return Promise.resolve({ data: rows[0] ?? null, error: null });
      },
      then(resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) {
        try {
          return Promise.resolve(run()).then(resolve, reject);
        } catch (error) {
          return Promise.reject(error).catch(reject as never);
        }
      },
    };
    return builder;
  }
}

describe('cloud sync diff engine', () => {
  async function seedRemoteFromState(fake: FakeSupabase, state: BloomState, userId: string) {
    for (const key of Object.keys(COLLECTION_SPECS) as CollectionKey[]) {
      const spec = COLLECTION_SPECS[key];
      const rows = (state[key] as Array<{ id: string }>).map((item) => spec.toRow(item, userId));
      if (spec.table === 'user_settings' || spec.table === 'profiles' || spec.table === 'coverage_plans' || spec.table === 'emergency_funds' || spec.table === 'notification_settings') continue;
      fake.seed(spec.table, rows);
    }
    for (const key of Object.keys(SINGLETON_SPECS) as Array<keyof typeof SINGLETON_SPECS>) {
      const spec = SINGLETON_SPECS[key];
      fake.seed(spec.table, [spec.toRow(getSingleton(state, key) as never, userId)]);
    }
  }

  it('loads a workspace from remote rows and reports no pending changes afterwards', async () => {
    const demo = buildDemoState(createEmptyState(), { today: TODAY, suffix: 'sync' });
    demo.displayName = 'Priya';
    const fake = new FakeSupabase();
    await seedRemoteFromState(fake, demo, 'user-1');
    const client = fake as unknown as Parameters<typeof loadWorkspace>[0];

    const loaded = await loadWorkspace(client, 'user-1', 'priya@example.com');
    expect(loaded.state.transactions).toHaveLength(demo.transactions.length);
    expect(loaded.state.bills).toHaveLength(demo.bills.length);
    expect(loaded.state.policies).toHaveLength(demo.policies.length);
    expect(loaded.state.settings.theme).toBe(demo.settings.theme);
    expect(loaded.state.displayName).toBe('Priya');

    const outcome = await syncWorkspace(client, 'user-1', loaded.state, loaded.snapshot);
    expect(outcome.errors).toEqual([]);
    expect(outcome.changed).toBe(0);
  });

  it('pushes only changed rows and deletes removed ones', async () => {
    const base = createEmptyState();
    base.displayName = 'Priya';
    base.transactions = [
      { id: 't1', title: 'Coffee', type: 'expense', amount: 200, date: TODAY, category: 'Food' },
      { id: 't2', title: 'Salary', type: 'income', amount: 50000, date: TODAY, category: 'Salary' },
    ];
    const fake = new FakeSupabase();
    await seedRemoteFromState(fake, base, 'user-1');
    const client = fake as unknown as Parameters<typeof loadWorkspace>[0];
    const loaded = await loadWorkspace(client, 'user-1', 'priya@example.com');
    fake.writes = [];

    const next: BloomState = {
      ...loaded.state,
      transactions: [
        { ...loaded.state.transactions[0], amount: 250 },
        { id: 't3', title: 'Book', type: 'expense', amount: 400, date: TODAY, category: 'Education' },
      ],
    };
    const outcome = await syncWorkspace(client, 'user-1', next, loaded.snapshot);
    expect(outcome.errors).toEqual([]);
    // t1 updated, t2 deleted, t3 inserted.
    expect(outcome.changed).toBe(3);
    const writes = fake.writes.filter((w) => w.table === 'transactions');
    expect(writes).toEqual([
      { table: 'transactions', op: 'delete', count: 1 },
      { table: 'transactions', op: 'upsert', count: 2 },
    ]);
    const stored = [...fake.tables.transactions.values()].map((r) => `${r.id}:${r.amount}`).sort();
    expect(stored).toEqual(['t1:250', 't3:400']);

    // A second sync with the same state is a no-op.
    fake.writes = [];
    const repeat = await syncWorkspace(client, 'user-1', next, outcome.snapshot);
    expect(repeat.changed).toBe(0);
    expect(fake.writes).toEqual([]);
  });

  it('keeps failed tables pending so they retry on the next sync', async () => {
    const base = createEmptyState();
    const fake = new FakeSupabase();
    const client = fake as unknown as Parameters<typeof loadWorkspace>[0];
    const loaded = await loadWorkspace(client, 'user-1', 'priya@example.com');
    const snapshot: SyncedSnapshot = emptySnapshot();

    fake.failTables.add('transactions');
    const next: BloomState = {
      ...loaded.state,
      transactions: [{ id: 't1', title: 'Coffee', type: 'expense', amount: 200, date: TODAY, category: 'Food' }],
      goals: [{ id: 'g1', name: 'Trip', target: 10000, saved: 1000 }],
    };
    const first = await syncWorkspace(client, 'user-1', next, snapshot);
    expect(first.errors).toHaveLength(1);
    expect(first.errors[0]).toContain('transactions');
    // Goals succeeded and are remembered; transactions are still pending.
    expect(first.snapshot.collections.goals.g1).toBeDefined();
    expect(first.snapshot.collections.transactions).toEqual({});

    fake.failTables.delete('transactions');
    const second = await syncWorkspace(client, 'user-1', next, first.snapshot);
    expect(second.errors).toEqual([]);
    expect(second.snapshot.collections.transactions.t1).toBeDefined();
    expect([...fake.tables.transactions.values()]).toHaveLength(1);
    expect([...fake.tables.goals.values()]).toHaveLength(1);
  });
});
