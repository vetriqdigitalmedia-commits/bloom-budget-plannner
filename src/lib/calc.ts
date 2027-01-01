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
  Goal,
  InsurancePolicy,
  Transaction,
} from '../types';
import { INSURANCE_FREQUENCIES, LIMITS } from './constants';
import {
  addDaysISO,
  addMonthsISO,
  currentMonthKey,
  daysBetween,
  dueInfo,
  monthKeyOf,
  todayISO,
  type DueInfo,
} from './dates';
import { clamp, round2, safeNumber } from './format';

/* ------------------------------------------------------------------ */
/* SIP calculator                                                      */
/* ------------------------------------------------------------------ */

export interface SipInput {
  monthlyInvestment: number;
  annualReturn: number;
  years: number;
  stepUpPct?: number;
  startDate?: string;
}

export interface SipMonthRow {
  month: number;
  date: string;
  contribution: number;
  invested: number;
  value: number;
  returns: number;
}

export interface SipYearRow {
  year: number;
  invested: number;
  value: number;
  returns: number;
}

export interface SipResult {
  input: { monthlyInvestment: number; annualReturn: number; years: number; stepUpPct: number; startDate: string };
  months: number;
  invested: number;
  returns: number;
  maturity: number;
  returnPct: number;
  multiple: number;
  monthly: SipMonthRow[];
  yearly: SipYearRow[];
}

/**
 * Estimates a monthly SIP with contributions at the start of each month and
 * monthly compounding. Optional annual step-up raises the contribution at the
 * start of every 12-month block. Estimates only — returns are not guaranteed.
 */
export function calculateSip(input: SipInput, today = todayISO()): SipResult {
  const monthlyInvestment = clamp(safeNumber(input.monthlyInvestment), 0, LIMITS.amountMax);
  const annualReturn = clamp(safeNumber(input.annualReturn), LIMITS.sipReturn.min, LIMITS.sipReturn.max);
  const years = Math.round(clamp(safeNumber(input.years, 1), LIMITS.sipYears.min, LIMITS.sipYears.max));
  const stepUpPct = clamp(safeNumber(input.stepUpPct), LIMITS.sipStepUp.min, LIMITS.sipStepUp.max);
  const startDate = input.startDate && /^\d{4}-\d{2}-\d{2}$/.test(input.startDate) ? input.startDate : today;
  const monthlyRate = annualReturn / 100 / 12;
  const totalMonths = years * 12;

  let balance = 0;
  let invested = 0;
  const monthly: SipMonthRow[] = [];
  const yearly: SipYearRow[] = [];

  for (let month = 1; month <= totalMonths; month += 1) {
    const yearIndex = Math.floor((month - 1) / 12);
    const contribution = monthlyInvestment * Math.pow(1 + stepUpPct / 100, yearIndex);
    // Contribution at the start of the month, growth applied for the whole month.
    balance = (balance + contribution) * (1 + monthlyRate);
    invested += contribution;
    monthly.push({
      month,
      date: addMonthsISO(startDate, month - 1),
      contribution: round2(contribution),
      invested: round2(invested),
      value: round2(balance),
      returns: round2(balance - invested),
    });
    if (month % 12 === 0) {
      yearly.push({
        year: month / 12,
        invested: round2(invested),
        value: round2(balance),
        returns: round2(balance - invested),
      });
    }
  }

  const maturity = round2(balance);
  const investedTotal = round2(invested);
  const returns = round2(maturity - investedTotal);

  return {
    input: { monthlyInvestment, annualReturn, years, stepUpPct, startDate },
    months: totalMonths,
    invested: investedTotal,
    returns,
    maturity,
    returnPct: investedTotal > 0 ? returns / investedTotal : 0,
    multiple: investedTotal > 0 ? maturity / investedTotal : 0,
    monthly,
    yearly,
  };
}

/* ------------------------------------------------------------------ */
/* Emergency fund                                                      */
/* ------------------------------------------------------------------ */

export interface EmergencyResult {
  target: number;
  balance: number;
  opening: number;
  contributed: number;
  withdrawn: number;
  remaining: number;
  progress: number;
  funded: boolean;
  plannedMonthly: number;
  /** Months needed at the planned monthly contribution; null when no plan is set. */
  monthsRemaining: number | null;
  completionDate: string | null;
}

export interface EmergencyProjectionPoint {
  month: number;
  date: string;
  value: number;
  target: number;
}

export function calculateEmergency(
  settings: EmergencyFundSettings,
  transactions: EmergencyTransaction[],
  today = todayISO(),
): EmergencyResult {
  const monthlyEssential = Math.max(0, safeNumber(settings.monthlyEssentialExpenses));
  const targetMonths = settings.targetMonths === 3 || settings.targetMonths === 6 || settings.targetMonths === 12
    ? settings.targetMonths
    : 6;
  const target = round2(monthlyEssential * targetMonths);
  const opening = Math.max(0, safeNumber(settings.openingBalance));
  const contributed = round2(
    transactions.filter((t) => t.type === 'contribution').reduce((sum, t) => sum + Math.max(0, safeNumber(t.amount)), 0),
  );
  const withdrawn = round2(
    transactions.filter((t) => t.type === 'withdrawal').reduce((sum, t) => sum + Math.max(0, safeNumber(t.amount)), 0),
  );
  const balance = round2(Math.max(0, opening + contributed - withdrawn));
  const remaining = round2(Math.max(0, target - balance));
  const progress = target > 0 ? balance / target : 0;
  const plannedMonthly = Math.max(0, safeNumber(settings.plannedMonthlyContribution));
  const funded = target > 0 && remaining <= 0;

  let monthsRemaining: number | null = null;
  let completionDate: string | null = null;
  if (funded) {
    monthsRemaining = 0;
    completionDate = today;
  } else if (plannedMonthly > 0 && remaining > 0) {
    monthsRemaining = Math.ceil(remaining / plannedMonthly);
    completionDate = addMonthsISO(today, monthsRemaining);
  }

  return {
    target,
    balance,
    opening,
    contributed,
    withdrawn,
    remaining,
    progress,
    funded,
    plannedMonthly,
    monthsRemaining,
    completionDate,
  };
}

/** Month-by-month savings projection up to `maxMonths`, stopping once the target is reached. */
export function emergencyProjection(
  result: EmergencyResult,
  today = todayISO(),
  maxMonths = 60,
): EmergencyProjectionPoint[] {
  if (result.funded || result.plannedMonthly <= 0 || result.target <= 0) {
    return [{ month: 0, date: today, value: result.balance, target: result.target }];
  }
  const horizon = Math.min(result.monthsRemaining ?? maxMonths, maxMonths);
  const points: EmergencyProjectionPoint[] = [];
  for (let month = 0; month <= horizon; month += 1) {
    points.push({
      month,
      date: addMonthsISO(today, month),
      value: round2(Math.min(result.target, result.balance + result.plannedMonthly * month)),
      target: result.target,
    });
  }
  return points;
}

/* ------------------------------------------------------------------ */
/* Debt payoff (snowball vs avalanche)                                 */
/* ------------------------------------------------------------------ */

export interface PayoffResult {
  feasible: boolean;
  months: number;
  totalInterest: number;
  totalPaid: number;
  order: string[];
  reason?: string;
}

const MAX_PAYOFF_MONTHS = 600;

export function sortDebtsForStrategy(debts: Debt[], strategy: 'snowball' | 'avalanche'): Debt[] {
  const copy = [...debts];
  if (strategy === 'avalanche') {
    copy.sort((a, b) => b.apr - a.apr || a.balance - b.balance || a.name.localeCompare(b.name));
  } else {
    copy.sort((a, b) => a.balance - b.balance || b.apr - a.apr || a.name.localeCompare(b.name));
  }
  return copy;
}

/**
 * Simulates paying every debt's minimum plus `extraMonthly`, rolling freed
 * minimums and the extra amount onto the priority debt (snowball = smallest
 * balance first, avalanche = highest APR first). Interest compounds monthly.
 */
export function simulateDebtPayoff(
  debts: Debt[],
  extraMonthly: number,
  strategy: 'snowball' | 'avalanche',
): PayoffResult {
  const extra = Math.max(0, safeNumber(extraMonthly));
  const active = debts
    .filter((debt) => safeNumber(debt.balance) > 0.005)
    .map((debt) => ({
      id: debt.id,
      name: debt.name,
      balance: safeNumber(debt.balance),
      apr: Math.max(0, safeNumber(debt.apr)),
      minimum: Math.max(0, safeNumber(debt.minimum)),
    }));
  const ordered = sortDebtsForStrategy(active, strategy) as typeof active;
  const order = ordered.map((debt) => debt.id);

  if (ordered.length === 0) {
    return { feasible: true, months: 0, totalInterest: 0, totalPaid: 0, order: [] };
  }

  // The monthly outlay stays constant: every original minimum plus the extra.
  // As debts are cleared, their minimums roll onto the next priority debt.
  const monthlyBudget = ordered.reduce((sum, debt) => sum + debt.minimum, 0) + extra;
  if (monthlyBudget <= 0) {
    return {
      feasible: false,
      months: 0,
      totalInterest: 0,
      totalPaid: 0,
      order,
      reason: 'Add a minimum payment or an extra monthly amount to simulate a payoff.',
    };
  }

  let totalInterest = 0;
  let totalPaid = 0;

  for (let month = 1; month <= MAX_PAYOFF_MONTHS; month += 1) {
    const openDebts = ordered.filter((debt) => debt.balance > 0.005);
    if (openDebts.length === 0) {
      return {
        feasible: true,
        months: month - 1,
        totalInterest: round2(totalInterest),
        totalPaid: round2(totalPaid),
        order,
      };
    }
    const balanceBefore = openDebts.reduce((sum, debt) => sum + debt.balance, 0);

    // Interest for the month.
    for (const debt of openDebts) {
      const interest = debt.balance * (debt.apr / 100 / 12);
      debt.balance += interest;
      totalInterest += interest;
    }

    // 1) Every open debt gets its minimum payment (or whatever is left on it).
    let paidThisMonth = 0;
    for (const debt of ordered) {
      if (debt.balance <= 0) continue;
      const minimumPayment = Math.min(debt.balance, debt.minimum);
      debt.balance -= minimumPayment;
      paidThisMonth += minimumPayment;
    }

    // 2) Whatever is left of the fixed monthly outlay — the extra amount plus
    //    every freed-up minimum — rolls onto the priority debt (snowball:
    //    smallest balance first, avalanche: highest APR first).
    let leftover = Math.max(0, monthlyBudget - paidThisMonth);
    for (const debt of ordered) {
      if (leftover <= 0) break;
      if (debt.balance <= 0) continue;
      const payment = Math.min(debt.balance, leftover);
      debt.balance -= payment;
      leftover -= payment;
      paidThisMonth += payment;
    }
    totalPaid += paidThisMonth;

    const balanceAfter = ordered.reduce((sum, debt) => sum + Math.max(0, debt.balance), 0);
    if (balanceAfter <= 0.01) {
      return {
        feasible: true,
        months: month,
        totalInterest: round2(totalInterest),
        totalPaid: round2(totalPaid),
        order,
      };
    }
    if (balanceAfter >= balanceBefore - 0.005) {
      return {
        feasible: false,
        months: 0,
        totalInterest: round2(totalInterest),
        totalPaid: round2(totalPaid),
        order,
        reason: 'Minimum payments do not cover the monthly interest. Increase your monthly payment.',
      };
    }
  }

  return {
    feasible: false,
    months: MAX_PAYOFF_MONTHS,
    totalInterest: round2(totalInterest),
    totalPaid: round2(totalPaid),
    order,
    reason: `Balance would not clear within ${MAX_PAYOFF_MONTHS / 12} years at this payment level.`,
  };
}

/* ------------------------------------------------------------------ */
/* Bills                                                               */
/* ------------------------------------------------------------------ */

/** Advances a recurring bill to its next due date after `fromDate`. One-time bills stay put. */
export function advanceDueDate(due: string, frequency: BillFrequency, fromDate: string): string {
  if (frequency === 'one-time') return due;
  const step = (date: string): string => {
    switch (frequency) {
      case 'weekly':
        return addDaysISO(date, 7);
      case 'monthly':
        return addMonthsISO(date, 1);
      case 'quarterly':
        return addMonthsISO(date, 3);
      case 'half-yearly':
        return addMonthsISO(date, 6);
      case 'yearly':
        return addMonthsISO(date, 12);
      default:
        return date;
    }
  };
  let next = step(due);
  let guard = 0;
  while (next <= fromDate && guard < 3000) {
    next = step(next);
    guard += 1;
  }
  return next;
}

export interface BillWithDue extends Omit<Bill, 'due'> {
  due: DueInfo;
  reminderLead: number;
}

export interface BillsSummary {
  unpaidCount: number;
  overdueCount: number;
  dueTodayCount: number;
  dueSoonCount: number;
  overdueAmount: number;
  dueThisMonthAmount: number;
  upcomingTotal: number;
  paidCount: number;
}

export function billDueInfo(bill: Bill, today = todayISO()): DueInfo {
  return dueInfo(bill.due, today, bill.status === 'paid');
}

export function sortBillsByDue(bills: Bill[]): Bill[] {
  return [...bills].sort((a, b) => a.due.localeCompare(b.due) || a.name.localeCompare(b.name));
}

export function summarizeBills(bills: Bill[], leadDays: number, today = todayISO()): BillsSummary {
  const summary: BillsSummary = {
    unpaidCount: 0,
    overdueCount: 0,
    dueTodayCount: 0,
    dueSoonCount: 0,
    overdueAmount: 0,
    dueThisMonthAmount: 0,
    upcomingTotal: 0,
    paidCount: 0,
  };
  const month = monthKeyOf(today);
  for (const bill of bills) {
    if (bill.status === 'paid') {
      summary.paidCount += 1;
      continue;
    }
    summary.unpaidCount += 1;
    const days = daysBetween(today, bill.due);
    summary.upcomingTotal += bill.amount;
    if (monthKeyOf(bill.due) === month) summary.dueThisMonthAmount += bill.amount;
    if (days < 0) {
      summary.overdueCount += 1;
      summary.overdueAmount += bill.amount;
    } else if (days === 0) {
      summary.dueTodayCount += 1;
    } else if (days <= Math.max(leadDays, 0)) {
      summary.dueSoonCount += 1;
    }
  }
  return summary;
}

export function markBillPaidInList(bills: Bill[], id: string, today = todayISO()): Bill[] {
  return bills.map((bill) => {
    if (bill.id !== id) return bill;
    if (bill.frequency === 'one-time' || bill.status === 'paid') {
      return { ...bill, status: 'paid', lastPaidDate: today };
    }
    return {
      ...bill,
      due: advanceDueDate(bill.due, bill.frequency, today),
      status: 'unpaid',
      lastPaidDate: today,
    };
  });
}

/* ------------------------------------------------------------------ */
/* Life insurance                                                      */
/* ------------------------------------------------------------------ */

const INSURANCE_STEP_MONTHS: Record<string, number> = {
  monthly: 1,
  quarterly: 3,
  'half-yearly': 6,
  yearly: 12,
};

/** Next premium due date for an active policy (null for single-premium / invalid dates). */
export function nextPremiumDate(policy: InsurancePolicy, today = todayISO()): string | null {
  if (policy.paymentFrequency === 'single') return null;
  const step = INSURANCE_STEP_MONTHS[policy.paymentFrequency];
  if (!step || !/^\d{4}-\d{2}-\d{2}$/.test(policy.startDate ?? '')) return null;
  let candidate = policy.startDate;
  let stepCount = 0;
  while (candidate < today && stepCount < 3000) {
    stepCount += 1;
    candidate = addMonthsISO(policy.startDate, step * stepCount);
  }
  return candidate;
}

export function annualPremium(policy: InsurancePolicy): number {
  const frequency = INSURANCE_FREQUENCIES.find((item) => item.value === policy.paymentFrequency);
  if (!frequency || frequency.perYear === 0) return 0;
  return round2(policy.premiumAmount * frequency.perYear);
}

export interface UpcomingPremium {
  policy: InsurancePolicy;
  date: string;
  days: number;
  info: DueInfo;
}

export function upcomingPremiums(policies: InsurancePolicy[], today = todayISO()): UpcomingPremium[] {
  return policies
    .filter((policy) => policy.status === 'active')
    .map((policy) => {
      const date = nextPremiumDate(policy, today);
      if (!date) return null;
      return { policy, date, days: daysBetween(today, date), info: dueInfo(date, today) };
    })
    .filter((item): item is UpcomingPremium => item !== null)
    .sort((a, b) => a.date.localeCompare(b.date) || a.policy.policyName.localeCompare(b.policy.policyName));
}

export interface UpcomingRenewal {
  policy: InsurancePolicy;
  date: string;
  days: number;
  info: DueInfo;
}

export function upcomingRenewals(policies: InsurancePolicy[], today = todayISO()): UpcomingRenewal[] {
  return policies
    .filter((policy) => policy.status === 'active' || policy.status === 'lapsed')
    .map((policy) => {
      const date = policy.renewalDate;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '')) return null;
      return { policy, date, days: daysBetween(today, date), info: dueInfo(date, today) };
    })
    .filter((item): item is UpcomingRenewal => item !== null)
    .sort((a, b) => a.date.localeCompare(b.date));
}

export interface CoverageResult {
  incomeReplacement: number;
  debts: number;
  futureGoals: number;
  finalExpenses: number;
  totalNeeds: number;
  existingSavings: number;
  existingCover: number;
  recommendedCover: number;
  additionalCover: number;
  totalActiveCover: number;
  activePolicyCount: number;
}

/**
 * Simple needs-based cover estimate:
 * (annual income × replacement years) + debts + future goals + final expenses − existing savings.
 * The gap is whatever part of that recommended cover isn't already covered by active policies.
 */
export function calculateCoverage(plan: CoveragePlan, totalDebts: number, policies: InsurancePolicy[]): CoverageResult {
  const annualIncome = Math.max(0, safeNumber(plan.annualIncome));
  const replacementYears = clamp(safeNumber(plan.replacementYears, 10), 0, 40);
  const incomeReplacement = round2(annualIncome * replacementYears);
  const debts = round2(Math.max(0, safeNumber(totalDebts)));
  const futureGoals = round2(Math.max(0, safeNumber(plan.futureGoals)));
  const finalExpenses = round2(Math.max(0, safeNumber(plan.finalExpenses)));
  const existingSavings = round2(Math.max(0, safeNumber(plan.existingSavings)));
  const totalNeeds = round2(incomeReplacement + debts + futureGoals + finalExpenses);
  const recommendedCover = round2(Math.max(0, totalNeeds - existingSavings));
  const activePolicies = policies.filter((policy) => policy.status === 'active');
  const existingCover = round2(activePolicies.reduce((sum, policy) => sum + Math.max(0, safeNumber(policy.coverageAmount)), 0));
  const additionalCover = round2(Math.max(0, recommendedCover - existingCover));
  return {
    incomeReplacement,
    debts,
    futureGoals,
    finalExpenses,
    totalNeeds,
    existingSavings,
    existingCover,
    totalActiveCover: existingCover,
    activePolicyCount: activePolicies.length,
    recommendedCover,
    additionalCover,
  };
}

/* ------------------------------------------------------------------ */
/* Reporting helpers                                                   */
/* ------------------------------------------------------------------ */

export interface MonthTotals {
  month: string;
  income: number;
  expenses: number;
  net: number;
  savingsRate: number;
}

export function transactionsInMonth(transactions: Transaction[], month: string): Transaction[] {
  return transactions.filter((transaction) => monthKeyOf(transaction.date) === month);
}

export function monthTotals(transactions: Transaction[], month: string): MonthTotals {
  let income = 0;
  let expenses = 0;
  for (const transaction of transactions) {
    if (monthKeyOf(transaction.date) !== month) continue;
    if (transaction.type === 'income') income += transaction.amount;
    else expenses += transaction.amount;
  }
  income = round2(income);
  expenses = round2(expenses);
  const net = round2(income - expenses);
  return { month, income, expenses, net, savingsRate: income > 0 ? net / income : 0 };
}

export interface CategorySpend {
  category: string;
  amount: number;
  share: number;
}

export function spendingByCategory(transactions: Transaction[], month: string): CategorySpend[] {
  const totals = new Map<string, number>();
  let grand = 0;
  for (const transaction of transactions) {
    if (transaction.type !== 'expense' || monthKeyOf(transaction.date) !== month) continue;
    totals.set(transaction.category, (totals.get(transaction.category) ?? 0) + transaction.amount);
    grand += transaction.amount;
  }
  return [...totals.entries()]
    .map(([category, amount]) => ({ category, amount: round2(amount), share: grand > 0 ? amount / grand : 0 }))
    .sort((a, b) => b.amount - a.amount || a.category.localeCompare(b.category));
}

export interface CashflowPoint {
  month: string;
  income: number;
  expenses: number;
  savings: number;
  savingsRate: number;
}

export function cashflowSeries(transactions: Transaction[], months: string[]): CashflowPoint[] {
  return months.map((month) => {
    const totals = monthTotals(transactions, month);
    return {
      month,
      income: totals.income,
      expenses: totals.expenses,
      savings: totals.net,
      savingsRate: totals.savingsRate,
    };
  });
}

export interface BudgetRow {
  budget: Budget;
  spent: number;
  remaining: number;
  progress: number;
  over: boolean;
}

export interface BudgetSummary {
  planned: number;
  spentInBudgeted: number;
  totalSpent: number;
  unbudgetedSpent: number;
  remaining: number;
  rows: BudgetRow[];
  overCount: number;
}

export function buildBudgetSummary(state: Pick<BloomState, 'budgets' | 'transactions'>, month: string): BudgetSummary {
  const budgets = state.budgets.filter((budget) => budget.month === month);
  const spentMap = new Map<string, number>();
  let totalSpent = 0;
  for (const transaction of state.transactions) {
    if (transaction.type !== 'expense' || monthKeyOf(transaction.date) !== month) continue;
    spentMap.set(transaction.category, (spentMap.get(transaction.category) ?? 0) + transaction.amount);
    totalSpent += transaction.amount;
  }
  const budgetedCategories = new Set(budgets.map((budget) => budget.category));
  let unbudgetedSpent = 0;
  for (const [category, amount] of spentMap.entries()) {
    if (!budgetedCategories.has(category)) unbudgetedSpent += amount;
  }
  const rows: BudgetRow[] = budgets.map((budget) => {
    const spent = round2(spentMap.get(budget.category) ?? 0);
    const remaining = round2(budget.limit - spent);
    return {
      budget,
      spent,
      remaining,
      progress: budget.limit > 0 ? spent / budget.limit : spent > 0 ? 1 : 0,
      over: spent > budget.limit,
    };
  });
  const planned = round2(budgets.reduce((sum, budget) => sum + budget.limit, 0));
  const spentInBudgeted = round2(rows.reduce((sum, row) => sum + row.spent, 0));
  return {
    planned,
    spentInBudgeted,
    totalSpent: round2(totalSpent),
    unbudgetedSpent: round2(unbudgetedSpent),
    remaining: round2(planned - spentInBudgeted),
    rows,
    overCount: rows.filter((row) => row.over).length,
  };
}

export interface NetWorthSummary {
  assets: number;
  liabilities: number;
  netWorth: number;
}

export function summarizeNetWorth(accounts: Account[]): NetWorthSummary {
  let assets = 0;
  let liabilities = 0;
  for (const account of accounts) {
    if (account.type === 'Liability') liabilities += account.balance;
    else assets += account.balance;
  }
  assets = round2(assets);
  liabilities = round2(liabilities);
  return { assets, liabilities, netWorth: round2(assets - liabilities) };
}

export interface GoalProgress {
  progress: number;
  remaining: number;
  complete: boolean;
}

export function goalProgress(goal: Pick<Goal, 'target' | 'saved'>): GoalProgress {
  const target = Math.max(0, goal.target);
  const saved = Math.max(0, goal.saved);
  const remaining = round2(Math.max(0, target - saved));
  return {
    progress: target > 0 ? saved / target : saved > 0 ? 1 : 0,
    remaining,
    complete: target > 0 && remaining <= 0,
  };
}

export interface GoalPace {
  monthsLeft: number;
  monthly: number;
  pastDue: boolean;
}

/** Monthly amount needed to reach a goal by its target date (null when no valid date). */
export function goalPace(goal: Pick<Goal, 'target' | 'saved' | 'targetDate'>, today = todayISO()): GoalPace | null {
  const { remaining, complete } = goalProgress(goal);
  if (complete) return { monthsLeft: 0, monthly: 0, pastDue: false };
  if (!goal.targetDate || !/^\d{4}-\d{2}-\d{2}$/.test(goal.targetDate)) return null;
  const days = daysBetween(today, goal.targetDate);
  if (days < 0) return { monthsLeft: 0, monthly: remaining, pastDue: true };
  const monthsLeft = Math.max(1, Math.ceil(days / 30.4375));
  return { monthsLeft, monthly: round2(remaining / monthsLeft), pastDue: false };
}

/** Total saved across goals (uncapped) — used on the dashboard. */
export function totalGoalSavings(goals: Goal[]): number {
  return round2(goals.reduce((sum, goal) => sum + Math.max(0, goal.saved), 0));
}

export function defaultReportMonth(state: Pick<BloomState, 'transactions'>, today = todayISO()): string {
  return currentMonthKey(today);
}
