import type {
  Account,
  Bill,
  BloomState,
  Budget,
  Debt,
  EmergencyTransaction,
  Envelope,
  Goal,
  InsurancePolicy,
  Paycheck,
  SipPlan,
  Transaction,
} from '../types';
import { addDaysISO, addMonthsISO, addMonthsToMonth, monthEnd, monthKeyOf, todayISO } from './dates';
import { uid } from './format';
import { defaultCoverage, defaultEmergency } from './state';

function dayInMonth(month: string, day: number, today: string): string {
  const lastDay = Number(monthEnd(month).slice(8, 10));
  let clamped = Math.min(Math.max(1, day), lastDay);
  if (month === monthKeyOf(today)) {
    clamped = Math.min(clamped, Number(today.slice(8, 10)));
  }
  return `${month}-${String(clamped).padStart(2, '0')}`;
}

interface DemoOptions {
  today?: string;
  /** Prefix for generated ids, useful for deterministic tests. */
  suffix?: string;
}

/**
 * Adds Bloom's sample household plan (Priya & Rohan) to the current state.
 * Every generated record is tagged `isDemo: true` so "Remove sample data"
 * can delete exactly these records and never touch the user's own entries.
 */
export function buildDemoState(state: BloomState, options: DemoOptions = {}): BloomState {
  const today = options.today ?? todayISO();
  const suffix = options.suffix ?? uid('demo').slice(-8);
  const id = (label: string) => `demo-${suffix}-${label}`;
  const current = monthKeyOf(today);
  const m0 = current;
  const m1 = addMonthsToMonth(current, -1);
  const m2 = addMonthsToMonth(current, -2);
  const next = addMonthsToMonth(current, 1);

  const transactions: Transaction[] = [];
  const addTx = (
    label: string,
    month: string,
    day: number,
    type: Transaction['type'],
    category: string,
    title: string,
    amount: number,
    note?: string,
  ) => {
    transactions.push({
      id: id(`tx-${label}`),
      title,
      type,
      amount,
      date: dayInMonth(month, day, today),
      category,
      note,
      isDemo: true,
    });
  };

  const monthlyPlan: { key: string; label: string; category: string; title: string; m2: number; m1: number; m0: number; day: number }[] = [
    { key: 'salary', label: 'salary', category: 'Salary', title: 'Monthly salary — Acme Design Studio', m2: 85000, m1: 85000, m0: 85000, day: 1 },
    { key: 'rent', label: 'rent', category: 'Housing', title: 'House rent', m2: 22000, m1: 22000, m0: 22000, day: 3 },
    { key: 'groceries', label: 'groceries', category: 'Groceries', title: 'BigBasket groceries', m2: 9200, m1: 10400, m0: 8600, day: 6 },
    { key: 'food', label: 'food', category: 'Food', title: 'Dining out & cafes', m2: 3600, m1: 4200, m0: 2900, day: 9 },
    { key: 'transport', label: 'transport', category: 'Transport', title: 'Cab & fuel', m2: 2800, m1: 2600, m0: 2100, day: 11 },
    { key: 'utilities', label: 'utilities', category: 'Utilities', title: 'Electricity & gas', m2: 2400, m1: 2600, m0: 1850, day: 14 },
    { key: 'shopping', label: 'shopping', category: 'Shopping', title: 'Myntra & household shopping', m2: 4500, m1: 3200, m0: 2400, day: 17 },
    { key: 'entertainment', label: 'ent', category: 'Entertainment', title: 'Movies & weekend outings', m2: 1500, m1: 1200, m0: 900, day: 20 },
    { key: 'health', label: 'health', category: 'Health', title: 'Pharmacy & check-up', m2: 1200, m1: 2000, m0: 850, day: 22 },
    { key: 'subscriptions', label: 'subs', category: 'Subscriptions', title: 'Streaming & app subscriptions', m2: 899, m1: 899, m0: 899, day: 24 },
    { key: 'personal', label: 'personal', category: 'Personal', title: 'Salon & personal care', m2: 1400, m1: 1500, m0: 1200, day: 25 },
  ];

  const months: Array<{ month: string; field: 'm2' | 'm1' | 'm0' }> = [
    { month: m2, field: 'm2' },
    { month: m1, field: 'm1' },
    { month: m0, field: 'm0' },
  ];

  for (const { month, field } of months) {
    for (const item of monthlyPlan) {
      if (month === current && item.day > Number(today.slice(8, 10))) continue;
      addTx(`${field}-${item.key}`, month, item.day, item.category === 'Salary' ? 'income' : 'expense', item.category, item.title, item[field]);
    }
  }
  // Freelance income in each month (skipped for the current month if the 12th hasn't arrived).
  addTx('m2-freelance', m2, 12, 'income', 'Freelance', 'Brand design project', 12000);
  addTx('m1-freelance', m1, 12, 'income', 'Freelance', 'Landing page redesign', 8000);
  if (Number(today.slice(8, 10)) >= 12) {
    addTx('m0-freelance', current, 12, 'income', 'Freelance', 'Mobile app audit', 15000);
  }
  addTx('m1-education', m1, 16, 'expense', 'Education', 'Online course', 3000);
  addTx('m1-gift', m1, 26, 'expense', 'Gifts & Donations', 'Birthday gift', 1800);

  const budgets: Budget[] = [
    { id: id('budget-housing'), month: current, category: 'Housing', limit: 22000, isDemo: true },
    { id: id('budget-groceries'), month: current, category: 'Groceries', limit: 9000, isDemo: true },
    { id: id('budget-food'), month: current, category: 'Food', limit: 3500, isDemo: true },
    { id: id('budget-transport'), month: current, category: 'Transport', limit: 3000, isDemo: true },
    { id: id('budget-utilities'), month: current, category: 'Utilities', limit: 2200, isDemo: true },
    { id: id('budget-shopping'), month: current, category: 'Shopping', limit: 2500, isDemo: true },
    { id: id('budget-ent'), month: current, category: 'Entertainment', limit: 1500, isDemo: true },
    { id: id('budget-personal'), month: current, category: 'Personal', limit: 2000, isDemo: true },
  ];

  const envelopes: Envelope[] = [
    { id: id('env-groceries'), category: 'Groceries', amount: 9000, used: 8600, isDemo: true },
    { id: id('env-eating'), category: 'Eating out', amount: 3500, used: 2900, isDemo: true },
    { id: id('env-transport'), category: 'Transport', amount: 3000, used: 2100, isDemo: true },
    { id: id('env-shopping'), category: 'Shopping & fun', amount: 4000, used: 3300, isDemo: true },
  ];

  const paychecks: Paycheck[] = [
    { id: id('pay-salary'), source: 'Monthly salary — Acme Design Studio', amount: 85000, date: `${next}-01`, isDemo: true },
  ];
  const freelanceDay = Number(today.slice(8, 10)) <= 15 ? dayInMonth(current, 15, today) : `${next}-15`;
  paychecks.push({ id: id('pay-freelance'), source: 'Freelance retainer', amount: 15000, date: freelanceDay, isDemo: true });

  const bills: Bill[] = [
    {
      id: id('bill-electricity'),
      name: 'Electricity bill',
      amount: 1850,
      due: addDaysISO(today, -2),
      category: 'Electricity',
      frequency: 'monthly',
      status: 'unpaid',
      reminderDays: 3,
      notes: 'State electricity board',
      isDemo: true,
    },
    {
      id: id('bill-mobile'),
      name: 'Mobile recharge',
      amount: 599,
      due: today,
      category: 'Mobile',
      frequency: 'monthly',
      status: 'unpaid',
      reminderDays: 2,
      isDemo: true,
    },
    {
      id: id('bill-internet'),
      name: 'Home internet',
      amount: 999,
      due: addDaysISO(today, 3),
      category: 'Internet',
      frequency: 'monthly',
      status: 'unpaid',
      reminderDays: 4,
      isDemo: true,
    },
    {
      id: id('bill-rent'),
      name: 'House rent',
      amount: 22000,
      due: addDaysISO(today, 5),
      category: 'Rent',
      frequency: 'monthly',
      status: 'unpaid',
      reminderDays: 5,
      isDemo: true,
    },
    {
      id: id('bill-netflix'),
      name: 'Netflix subscription',
      amount: 649,
      due: addDaysISO(today, 6),
      category: 'Subscription',
      frequency: 'monthly',
      status: 'unpaid',
      isDemo: true,
    },
    {
      id: id('bill-car-loan'),
      name: 'Car loan EMI',
      amount: 8750,
      due: addDaysISO(today, 8),
      category: 'Loan',
      frequency: 'monthly',
      status: 'unpaid',
      reminderDays: 5,
      isDemo: true,
    },
    {
      id: id('bill-cloud'),
      name: 'Cloud storage',
      amount: 149,
      due: addDaysISO(today, 11),
      category: 'Custom',
      frequency: 'monthly',
      status: 'unpaid',
      isDemo: true,
    },
    {
      id: id('bill-insurance'),
      name: 'Health insurance premium',
      amount: 4200,
      due: addDaysISO(today, 16),
      category: 'Insurance',
      frequency: 'yearly',
      status: 'unpaid',
      reminderDays: 10,
      isDemo: true,
    },
    {
      id: id('bill-water'),
      name: 'Water bill',
      amount: 450,
      due: addDaysISO(today, -10),
      category: 'Custom',
      frequency: 'monthly',
      status: 'paid',
      lastPaidDate: addDaysISO(today, -10),
      isDemo: true,
    },
  ];

  const goals: Goal[] = [
    {
      id: id('goal-emergency'),
      name: 'Emergency fund',
      target: 300000,
      saved: 96000,
      targetDate: addMonthsISO(today, 18),
      priority: 'high',
      note: 'Six months of essential expenses',
      isDemo: true,
    },
    {
      id: id('goal-goa'),
      name: 'Goa trip',
      target: 60000,
      saved: 22500,
      targetDate: addMonthsISO(today, 8),
      priority: 'medium',
      note: 'Flights, stay and food',
      isDemo: true,
    },
    {
      id: id('goal-laptop'),
      name: 'New laptop',
      target: 120000,
      saved: 38000,
      targetDate: addMonthsISO(today, 10),
      priority: 'medium',
      isDemo: true,
    },
    {
      id: id('goal-home'),
      name: 'Home down payment',
      target: 1500000,
      saved: 210000,
      targetDate: addMonthsISO(today, 36),
      priority: 'high',
      isDemo: true,
    },
  ];

  const debts: Debt[] = [
    { id: id('debt-cc'), name: 'Credit card', balance: 48000, apr: 36, minimum: 2400, isDemo: true },
    { id: id('debt-personal'), name: 'Personal loan', balance: 185000, apr: 13.5, minimum: 6200, isDemo: true },
    { id: id('debt-education'), name: 'Education loan', balance: 320000, apr: 9.2, minimum: 5800, isDemo: true },
    { id: id('debt-car'), name: 'Car loan', balance: 410000, apr: 8.75, minimum: 8750, isDemo: true },
  ];

  const accounts: Account[] = [
    { id: id('acc-savings'), name: 'HDFC Savings', type: 'Asset', kind: 'Savings account', balance: 185000, isDemo: true },
    { id: id('acc-salary'), name: 'ICICI Salary Account', type: 'Asset', kind: 'Current account', balance: 42500, isDemo: true },
    { id: id('acc-cash'), name: 'Cash wallet', type: 'Asset', kind: 'Cash', balance: 6500, isDemo: true },
    { id: id('acc-funds'), name: 'Index funds — Groww', type: 'Asset', kind: 'Investment / Mutual funds', balance: 240000, isDemo: true },
    { id: id('acc-fd'), name: 'Fixed deposit', type: 'Asset', kind: 'Fixed deposit', balance: 100000, isDemo: true },
    { id: id('acc-cc'), name: 'HDFC Credit Card', type: 'Liability', kind: 'Credit card', balance: 48000, isDemo: true },
  ];

  const sipPlans: SipPlan[] = [
    { id: id('sip-wealth'), name: 'Wealth building SIP', monthlyInvestment: 15000, annualReturn: 12, years: 15, stepUpPct: 10, startDate: today, isDemo: true },
    { id: id('sip-retire'), name: 'Retirement SIP', monthlyInvestment: 8000, annualReturn: 11, years: 20, stepUpPct: 0, startDate: today, isDemo: true },
    { id: id('sip-education'), name: 'Child education SIP', monthlyInvestment: 5000, annualReturn: 10, years: 12, stepUpPct: 5, startDate: today, isDemo: true },
  ];

  const termStart = addMonthsISO(today, -48);
  const termRenewal = addMonthsISO(termStart, 48);
  const endowmentStart = addMonthsISO(addDaysISO(today, 3), -6);
  const endowmentRenewal = addMonthsISO(endowmentStart, 12);
  const policies: InsurancePolicy[] = [
    {
      id: id('pol-term'),
      policyName: 'Bloom Term Shield',
      provider: 'HDFC Life',
      policyNumber: 'TL-8842-1930',
      policyType: 'Term',
      premiumAmount: 14500,
      paymentFrequency: 'yearly',
      coverageAmount: 10000000,
      nominee: 'Ananya Sharma',
      startDate: termStart,
      renewalDate: termRenewal,
      status: 'active',
      notes: 'Pure protection term plan',
      isDemo: true,
    },
    {
      id: id('pol-endowment'),
      policyName: 'Jeevan Anand Endowment',
      provider: 'LIC of India',
      policyNumber: 'EN-55210-778',
      policyType: 'Endowment',
      premiumAmount: 12480,
      paymentFrequency: 'quarterly',
      coverageAmount: 2500000,
      nominee: 'Rohan Sharma',
      startDate: endowmentStart,
      renewalDate: endowmentRenewal,
      status: 'active',
      notes: 'Savings-linked cover with maturity benefit',
      isDemo: true,
    },
    {
      id: id('pol-ulip'),
      policyName: 'ULIP Growth Plan',
      provider: 'ICICI Prudential',
      policyNumber: 'UL-33019-204',
      policyType: 'ULIP',
      premiumAmount: 3000,
      paymentFrequency: 'monthly',
      coverageAmount: 1000000,
      nominee: 'Ananya Sharma',
      startDate: addMonthsISO(today, -30),
      renewalDate: addDaysISO(today, -40),
      status: 'lapsed',
      isDemo: true,
    },
  ];

  const emergencyTransactions: EmergencyTransaction[] = [
    { id: id('ef-1'), type: 'contribution', amount: 10000, date: addMonthsISO(today, -2), note: 'Monthly auto-save', isDemo: true },
    { id: id('ef-2'), type: 'contribution', amount: 10000, date: addMonthsISO(today, -1), note: 'Monthly auto-save', isDemo: true },
    { id: id('ef-3'), type: 'withdrawal', amount: 6000, date: addDaysISO(today, -9), note: 'Car repair', isDemo: true },
    { id: id('ef-4'), type: 'contribution', amount: 10000, date: addDaysISO(today, -2), note: 'Monthly auto-save', isDemo: true },
  ];

  return {
    ...state,
    isDemo: true,
    displayName: state.displayName || 'Priya',
    settings: { ...state.settings, onboardingDone: true },
    transactions: [...state.transactions, ...transactions],
    budgets: [...state.budgets, ...budgets],
    envelopes: [...state.envelopes, ...envelopes],
    paychecks: [...state.paychecks, ...paychecks],
    bills: [...state.bills, ...bills],
    goals: [...state.goals, ...goals],
    debts: [...state.debts, ...debts],
    accounts: [...state.accounts, ...accounts],
    sipPlans: [...state.sipPlans, ...sipPlans],
    policies: [...state.policies, ...policies],
    coverage: {
      age: 32,
      annualIncome: 1200000,
      dependents: 2,
      replacementYears: 12,
      futureGoals: 3000000,
      finalExpenses: 500000,
      existingSavings: 650000,
      isDemo: true,
    },
    emergency: {
      monthlyEssentialExpenses: 52000,
      targetMonths: 6,
      plannedMonthlyContribution: 10000,
      openingBalance: 65000,
      isDemo: true,
    },
    emergencyTransactions: [...state.emergencyTransactions, ...emergencyTransactions],
  };
}

/**
 * Removes only the sample records. Anything the user added while exploring
 * stays, as do all preferences, theme and currency choices.
 */
export function removeDemoData(state: BloomState): BloomState {
  const removedSourceIds = new Set<string>();
  for (const bill of state.bills) if (bill.isDemo) removedSourceIds.add(bill.id);
  for (const policy of state.policies) if (policy.isDemo) removedSourceIds.add(policy.id);

  const keep = <T extends { isDemo?: boolean }>(items: T[]): T[] => items.filter((item) => !item.isDemo);
  const emergencyWasDemo = state.emergency.isDemo === true;
  const coverageWasDemo = state.coverage.isDemo === true;

  const emergency = emergencyWasDemo ? defaultEmergency() : state.emergency;
  const coverage = coverageWasDemo ? defaultCoverage() : state.coverage;

  return {
    ...state,
    isDemo: false,
    transactions: keep(state.transactions),
    budgets: keep(state.budgets),
    envelopes: keep(state.envelopes),
    paychecks: keep(state.paychecks),
    bills: keep(state.bills),
    goals: keep(state.goals),
    debts: keep(state.debts),
    accounts: keep(state.accounts),
    sipPlans: keep(state.sipPlans),
    policies: keep(state.policies),
    coverage,
    emergency,
    // Only demo-tagged entries are removed. Anything the user recorded stays.
    emergencyTransactions: keep(state.emergencyTransactions),
    notifications: state.notifications.filter(
      (item) => !item.isDemo && !(item.sourceId && removedSourceIds.has(item.sourceId)),
    ),
    settings: { ...state.settings, onboardingDone: true },
  };
}

export function demoRecordCount(state: BloomState): number {
  let count = 0;
  const countList = (items: { isDemo?: boolean }[]) => items.reduce((n, item) => n + (item.isDemo ? 1 : 0), count);
  count += countList(state.transactions);
  count += countList(state.budgets);
  count += countList(state.envelopes);
  count += countList(state.paychecks);
  count += countList(state.bills);
  count += countList(state.goals);
  count += countList(state.debts);
  count += countList(state.accounts);
  count += countList(state.sipPlans);
  count += countList(state.policies);
  count += countList(state.emergencyTransactions);
  if (state.emergency.isDemo) count += 1;
  if (state.coverage.isDemo) count += 1;
  return count;
}
