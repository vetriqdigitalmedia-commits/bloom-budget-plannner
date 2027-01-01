import { describe, expect, it } from 'vitest';
import type { Bill, CoveragePlan, Debt, EmergencyFundSettings, EmergencyTransaction, InsurancePolicy } from '../types';
import {
  advanceDueDate,
  annualPremium,
  buildBudgetSummary,
  calculateCoverage,
  calculateEmergency,
  calculateSip,
  cashflowSeries,
  emergencyProjection,
  goalPace,
  goalProgress,
  markBillPaidInList,
  monthTotals,
  nextPremiumDate,
  simulateDebtPayoff,
  sortDebtsForStrategy,
  spendingByCategory,
  summarizeBills,
  summarizeNetWorth,
  upcomingPremiums,
  upcomingRenewals,
} from './calc';
import { addDaysISO, addMonthsISO, daysBetween, dueInfo, isValidISODate, monthEnd, lastNMonths } from './dates';
import { formatMoney, formatPercent, parseMoneyInput } from './format';

describe('date helpers', () => {
  it('clamps month-end dates when adding months', () => {
    expect(addMonthsISO('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonthsISO('2024-01-31', 1)).toBe('2024-02-29');
    expect(addMonthsISO('2026-01-31', 13)).toBe('2027-02-28');
    expect(addMonthsISO('2026-12-15', 1)).toBe('2027-01-15');
    expect(addMonthsISO('2026-03-31', -1)).toBe('2026-02-28');
  });

  it('adds days and computes day differences across DST boundaries', () => {
    expect(addDaysISO('2026-12-28', 7)).toBe('2027-01-04');
    expect(daysBetween('2026-03-01', '2026-04-01')).toBe(31);
    expect(daysBetween('2026-12-30', '2026-12-25')).toBe(-5);
    expect(daysBetween('2024-02-28', '2024-03-01')).toBe(2);
  });

  it('validates ISO dates strictly and handles month helpers', () => {
    expect(isValidISODate('2026-02-29')).toBe(false);
    expect(isValidISODate('2024-02-29')).toBe(true);
    expect(isValidISODate('2026-13-01')).toBe(false);
    expect(monthEnd('2026-02')).toBe('2026-02-28');
    expect(monthEnd('2024-02')).toBe('2024-02-29');
    expect(lastNMonths('2026-02', 3)).toEqual(['2025-12', '2026-01', '2026-02']);
    expect(lastNMonths('2026-01', 3)).toEqual(['2025-11', '2025-12', '2026-01']);
  });

  it('describes due dates in plain language', () => {
    expect(dueInfo('2026-12-28', '2026-12-30', false)).toMatchObject({ tone: 'overdue', days: -2, label: 'Overdue by 2 days' });
    expect(dueInfo('2026-12-30', '2026-12-30', false)).toMatchObject({ tone: 'today', label: 'Due today' });
    expect(dueInfo('2026-12-31', '2026-12-30', false)).toMatchObject({ tone: 'soon', label: 'Due tomorrow' });
    expect(dueInfo('2027-01-10', '2026-12-30', false).tone).toBe('later');
    expect(dueInfo('2026-12-20', '2026-12-30', true).tone).toBe('paid');
  });
});

describe('format helpers', () => {
  it('formats money in Indian and international styles', () => {
    expect(formatMoney(123456.78, { currency: 'INR', locale: 'en-IN' })).toContain('1,23,456.78');
    expect(formatMoney(123456, { currency: 'USD', locale: 'en-US' })).toBe('$123,456');
    expect(formatMoney(1250.5, { currency: 'INR', locale: 'en-IN' }, { compact: true })).toMatch(/₹1\.3K|₹1,250/);
    expect(formatMoney(0, { currency: 'EUR', locale: 'en-GB' })).toContain('0');
    expect(formatPercent(0.256, 1)).toBe('25.6%');
    expect(parseMoneyInput('1,25,000')).toBe(125000);
    expect(parseMoneyInput('')).toBeNull();
  });
});

describe('SIP calculator', () => {
  it('matches the standard SIP formula for a one-year plan', () => {
    const result = calculateSip({ monthlyInvestment: 1000, annualReturn: 12, years: 1, stepUpPct: 0 }, '2026-01-01');
    expect(result.invested).toBe(12000);
    expect(result.maturity).toBe(12809.33);
    expect(result.returns).toBe(809.33);
    expect(result.monthly).toHaveLength(12);
    expect(result.yearly).toHaveLength(1);
    expect(result.monthly[0]).toMatchObject({ month: 1, date: '2026-01-01', contribution: 1000, value: 1010 });
    expect(result.monthly[11].value).toBe(result.maturity);
    expect(result.yearly[0]).toEqual({ year: 1, invested: 12000, value: 12809.33, returns: 809.33 });
  });

  it('matches the closed-form formula over ten years', () => {
    const monthly = 10000;
    const r = 0.12 / 12;
    const n = 120;
    const expected = Math.round(monthly * ((Math.pow(1 + r, n) - 1) / r) * (1 + r) * 100) / 100;
    const result = calculateSip({ monthlyInvestment: monthly, annualReturn: 12, years: 10, stepUpPct: 0 }, '2026-04-15');
    expect(result.maturity).toBe(expected);
    expect(result.invested).toBe(1200000);
    expect(result.monthly).toHaveLength(120);
    expect(result.yearly).toHaveLength(10);
    expect(result.yearly[9].value).toBe(result.maturity);
    expect(result.returnPct).toBeCloseTo(result.returns / result.invested, 6);
  });

  it('handles a zero return rate as pure accumulation', () => {
    const result = calculateSip({ monthlyInvestment: 5000, annualReturn: 0, years: 3, stepUpPct: 0 }, '2026-01-01');
    expect(result.invested).toBe(180000);
    expect(result.maturity).toBe(180000);
    expect(result.returns).toBe(0);
  });

  it('applies an annual step-up at the start of every year', () => {
    const result = calculateSip({ monthlyInvestment: 1000, annualReturn: 0, years: 2, stepUpPct: 10 }, '2026-01-01');
    // Year 1: 12 × 1,000 = 12,000. Year 2: 12 × 1,100 = 13,200.
    expect(result.invested).toBe(25200);
    expect(result.maturity).toBe(25200);
    expect(result.monthly[11].contribution).toBe(1000);
    expect(result.monthly[12].contribution).toBe(1100);
    expect(result.yearly[1]).toMatchObject({ year: 2, invested: 25200, value: 25200 });
  });

  it('clamps out-of-range inputs and handles zero contributions', () => {
    const zero = calculateSip({ monthlyInvestment: 0, annualReturn: 12, years: 10 }, '2026-01-01');
    expect(zero.maturity).toBe(0);
    expect(zero.returns).toBe(0);
    const clamped = calculateSip({ monthlyInvestment: 1000, annualReturn: 99, years: 100, stepUpPct: 200 }, '2026-01-01');
    expect(clamped.input.annualReturn).toBe(30);
    expect(clamped.input.years).toBe(40);
    expect(clamped.input.stepUpPct).toBe(30);
    expect(clamped.monthly).toHaveLength(480);
  });
});

describe('emergency fund calculator', () => {
  const txns: EmergencyTransaction[] = [
    { id: 'a', type: 'contribution', amount: 10000, date: '2026-01-01' },
    { id: 'b', type: 'contribution', amount: 10000, date: '2026-02-01' },
    { id: 'c', type: 'withdrawal', amount: 6000, date: '2026-03-01' },
    { id: 'd', type: 'contribution', amount: 10000, date: '2026-04-01' },
  ];
  const settings: EmergencyFundSettings = {
    monthlyEssentialExpenses: 52000,
    targetMonths: 6,
    plannedMonthlyContribution: 10000,
    openingBalance: 65000,
  };

  it('computes target, balance, remaining and completion date', () => {
    const result = calculateEmergency(settings, txns, '2026-12-30');
    expect(result.target).toBe(312000);
    expect(result.contributed).toBe(30000);
    expect(result.withdrawn).toBe(6000);
    expect(result.balance).toBe(89000);
    expect(result.remaining).toBe(223000);
    expect(result.progress).toBeCloseTo(89000 / 312000, 6);
    expect(result.monthsRemaining).toBe(23);
    expect(result.completionDate).toBe(addMonthsISO('2026-12-30', 23));
    expect(result.funded).toBe(false);
  });

  it('supports 3, 6 and 12 month targets', () => {
    expect(calculateEmergency({ ...settings, targetMonths: 3 }, txns).target).toBe(156000);
    expect(calculateEmergency({ ...settings, targetMonths: 12 }, txns).target).toBe(624000);
  });

  it('marks a funded plan and handles a missing monthly contribution', () => {
    const funded = calculateEmergency({ ...settings, openingBalance: 400000 }, txns, '2026-12-30');
    expect(funded.funded).toBe(true);
    expect(funded.remaining).toBe(0);
    expect(funded.monthsRemaining).toBe(0);
    expect(funded.completionDate).toBe('2026-12-30');

    const noPlan = calculateEmergency({ ...settings, plannedMonthlyContribution: 0 }, txns, '2026-12-30');
    expect(noPlan.monthsRemaining).toBeNull();
    expect(noPlan.completionDate).toBeNull();
  });

  it('never reports a negative balance', () => {
    const result = calculateEmergency({ ...settings, openingBalance: 0 }, [{ id: 'x', type: 'withdrawal', amount: 5000, date: '2026-01-01' }]);
    expect(result.balance).toBe(0);
  });

  it('builds a capped projection that ends at the target', () => {
    const result = calculateEmergency(settings, txns, '2026-12-30');
    const points = emergencyProjection(result, '2026-12-30');
    expect(points).toHaveLength(24);
    expect(points[0].value).toBe(89000);
    expect(points[points.length - 1].value).toBe(312000);
    expect(points[points.length - 1].date).toBe(result.completionDate);

    const shortProjection = emergencyProjection(result, '2026-12-30', 6);
    expect(shortProjection).toHaveLength(7);
    expect(shortProjection[6].value).toBe(149000);

    const noPlan = calculateEmergency({ ...settings, plannedMonthlyContribution: 0 }, txns);
    expect(emergencyProjection(noPlan)).toHaveLength(1);
  });
});

describe('debt payoff simulation', () => {
  const debts: Debt[] = [
    { id: 'a', name: 'Card', balance: 5000, apr: 24, minimum: 150 },
    { id: 'b', name: 'Store card', balance: 3000, apr: 12, minimum: 100 },
  ];

  it('clears zero-interest debts on a constant monthly outlay', () => {
    const zero: Debt[] = [
      { id: 'a', name: 'Loan A', balance: 5000, apr: 0, minimum: 100 },
      { id: 'b', name: 'Loan B', balance: 1000, apr: 0, minimum: 50 },
    ];
    const snow = simulateDebtPayoff(zero, 0, 'snowball');
    expect(snow.feasible).toBe(true);
    expect(snow.order).toEqual(['b', 'a']);
    expect(snow.totalInterest).toBe(0);
    expect(snow.months).toBe(40);
    expect(snow.totalPaid).toBe(6000);

    const extra = simulateDebtPayoff(zero, 50, 'snowball');
    expect(extra.months).toBe(30); // 200/month → 6,000 / 200
    expect(extra.totalPaid).toBe(6000);
  });

  it('orders debts by strategy', () => {
    expect(sortDebtsForStrategy(debts, 'snowball').map((d) => d.id)).toEqual(['b', 'a']);
    expect(sortDebtsForStrategy(debts, 'avalanche').map((d) => d.id)).toEqual(['a', 'b']);
  });

  it('shows avalanche saving interest versus snowball when rates differ', () => {
    const snow = simulateDebtPayoff(debts, 100, 'snowball');
    const avalanche = simulateDebtPayoff(debts, 100, 'avalanche');
    expect(snow.feasible).toBe(true);
    expect(avalanche.feasible).toBe(true);
    expect(avalanche.totalInterest).toBeLessThanOrEqual(snow.totalInterest);
    expect(snow.order).toEqual(['b', 'a']);
    expect(avalanche.order).toEqual(['a', 'b']);
    // Total paid = principal + interest (within rounding).
    expect(avalanche.totalPaid).toBeCloseTo(8000 + avalanche.totalInterest, 1);
    expect(snow.totalPaid).toBeCloseTo(8000 + snow.totalInterest, 1);
  });

  it('computes an amortising loan consistently', () => {
    const loan: Debt[] = [{ id: 'x', name: 'Loan', balance: 12000, apr: 12, minimum: 1200 }];
    const result = simulateDebtPayoff(loan, 0, 'avalanche');
    expect(result.feasible).toBe(true);
    expect(result.months).toBe(11);
    expect(result.totalInterest).toBeGreaterThan(700);
    expect(result.totalInterest).toBeLessThan(900);
    expect(result.totalPaid).toBeCloseTo(12000 + result.totalInterest, 1);
  });

  it('reports infeasible plans instead of looping forever', () => {
    const bad: Debt[] = [{ id: 'x', name: 'High interest', balance: 10000, apr: 36, minimum: 200 }];
    const stuck = simulateDebtPayoff(bad, 0, 'avalanche');
    expect(stuck.feasible).toBe(false);
    expect(stuck.reason).toMatch(/interest/i);

    const fixed = simulateDebtPayoff(bad, 150, 'avalanche');
    expect(fixed.feasible).toBe(true);

    const empty = simulateDebtPayoff([], 100, 'snowball');
    expect(empty).toMatchObject({ feasible: true, months: 0, totalInterest: 0 });
  });
});

describe('bills', () => {
  const bill = (overrides: Partial<Bill>): Bill => ({
    id: 'b1',
    name: 'Electricity',
    amount: 1800,
    due: '2026-12-30',
    category: 'Electricity',
    frequency: 'monthly',
    status: 'unpaid',
    ...overrides,
  });

  it('advances recurring bills past the payment date', () => {
    expect(advanceDueDate('2026-12-30', 'monthly', '2026-12-30')).toBe('2027-01-30');
    expect(advanceDueDate('2026-01-31', 'monthly', '2026-01-31')).toBe('2026-02-28');
    expect(advanceDueDate('2026-01-01', 'monthly', '2026-03-15')).toBe('2026-04-01');
    expect(advanceDueDate('2026-12-28', 'weekly', '2026-12-29')).toBe('2027-01-04');
    expect(advanceDueDate('2026-03-31', 'quarterly', '2026-03-31')).toBe('2026-06-30');
    expect(advanceDueDate('2026-08-31', 'half-yearly', '2026-08-31')).toBe('2027-02-28');
    expect(advanceDueDate('2024-02-29', 'yearly', '2024-02-29')).toBe('2025-02-28');
    expect(advanceDueDate('2026-12-30', 'one-time', '2026-12-30')).toBe('2026-12-30');
  });

  it('marks one-time bills paid and advances recurring bills', () => {
    const oneTime = markBillPaidInList([bill({ id: 'o', frequency: 'one-time', due: '2026-12-20' })], 'o', '2026-12-30');
    expect(oneTime[0]).toMatchObject({ status: 'paid', due: '2026-12-20', lastPaidDate: '2026-12-30' });

    const recurring = markBillPaidInList([bill({ due: '2026-12-28' })], 'b1', '2026-12-30');
    expect(recurring[0]).toMatchObject({ status: 'unpaid', due: '2027-01-28', lastPaidDate: '2026-12-30' });
  });

  it('summarises overdue, due-today and upcoming bills', () => {
    const bills: Bill[] = [
      bill({ id: '1', due: '2026-12-25', amount: 500 }),
      bill({ id: '2', due: '2026-12-30', amount: 700 }),
      bill({ id: '3', due: '2027-01-02', amount: 300 }),
      bill({ id: '4', due: '2027-01-20', amount: 900 }),
      bill({ id: '5', due: '2026-12-20', amount: 100, status: 'paid' }),
    ];
    const summary = summarizeBills(bills, 5, '2026-12-30');
    expect(summary).toMatchObject({
      unpaidCount: 4,
      overdueCount: 1,
      overdueAmount: 500,
      dueTodayCount: 1,
      dueSoonCount: 1,
      paidCount: 1,
    });
    expect(summary.upcomingTotal).toBe(2400);
    expect(summary.dueThisMonthAmount).toBe(1200);
  });
});

describe('life insurance', () => {
  const policy = (overrides: Partial<InsurancePolicy>): InsurancePolicy => ({
    id: 'p1',
    policyName: 'Term Plan',
    provider: 'HDFC Life',
    policyNumber: 'TL-1',
    policyType: 'Term',
    premiumAmount: 14500,
    paymentFrequency: 'yearly',
    coverageAmount: 10000000,
    nominee: 'Ananya',
    startDate: '2023-05-01',
    renewalDate: '2027-01-15',
    status: 'active',
    ...overrides,
  });

  it('derives the next premium date from start date and frequency', () => {
    expect(nextPremiumDate(policy({}), '2026-12-30')).toBe('2027-05-01');
    expect(nextPremiumDate(policy({ paymentFrequency: 'monthly', startDate: '2026-11-15' }), '2026-12-30')).toBe('2027-01-15');
    expect(nextPremiumDate(policy({ paymentFrequency: 'quarterly', startDate: '2026-02-10' }), '2026-12-30')).toBe('2027-02-10');
    expect(nextPremiumDate(policy({ paymentFrequency: 'half-yearly', startDate: '2026-08-20' }), '2026-12-30')).toBe('2027-02-20');
    expect(nextPremiumDate(policy({ paymentFrequency: 'single' }), '2026-12-30')).toBeNull();
    expect(nextPremiumDate(policy({ startDate: '2027-03-01', paymentFrequency: 'yearly' }), '2026-12-30')).toBe('2027-03-01');
  });

  it('annualises premiums correctly', () => {
    expect(annualPremium(policy({ premiumAmount: 1000, paymentFrequency: 'monthly' }))).toBe(12000);
    expect(annualPremium(policy({ premiumAmount: 1000, paymentFrequency: 'quarterly' }))).toBe(4000);
    expect(annualPremium(policy({ premiumAmount: 1000, paymentFrequency: 'half-yearly' }))).toBe(2000);
    expect(annualPremium(policy({ premiumAmount: 1000, paymentFrequency: 'yearly' }))).toBe(1000);
    expect(annualPremium(policy({ premiumAmount: 1000, paymentFrequency: 'single' }))).toBe(0);
  });

  it('lists upcoming premiums and renewals for active policies first', () => {
    const soon = policy({ id: 'soon', policyName: 'Soon', paymentFrequency: 'quarterly', startDate: '2026-10-02', renewalDate: '2027-01-10' });
    const later = policy({ id: 'later', startDate: '2024-06-01' });
    const lapsed = policy({ id: 'lapsed', status: 'lapsed', paymentFrequency: 'monthly', startDate: '2026-12-01' });
    const premiums = upcomingPremiums([later, soon, lapsed], '2026-12-30');
    expect(premiums.map((p) => p.policy.id)).toEqual(['soon', 'later']);
    expect(premiums[0]).toMatchObject({ date: '2027-01-02', days: 3 });

    const renewals = upcomingRenewals(
      [later, soon, policy({ id: 'lapsed2', status: 'lapsed', renewalDate: '2027-01-20' })],
      '2026-12-30',
    );
    expect(renewals.map((r) => r.policy.id)).toEqual(['soon', 'later', 'lapsed2']);
  });

  it('estimates the cover gap with a needs-based calculator', () => {
    const plan: CoveragePlan = {
      age: 32,
      annualIncome: 1200000,
      dependents: 2,
      replacementYears: 12,
      futureGoals: 3000000,
      finalExpenses: 500000,
      existingSavings: 650000,
    };
    const policies = [
      policy({ id: 'a', coverageAmount: 10000000, status: 'active' }),
      policy({ id: 'b', coverageAmount: 2500000, status: 'active' }),
      policy({ id: 'c', coverageAmount: 5000000, status: 'lapsed' }),
    ];
    const result = calculateCoverage(plan, 963000, policies);
    expect(result.incomeReplacement).toBe(14400000);
    expect(result.totalNeeds).toBe(18863000);
    expect(result.recommendedCover).toBe(18213000);
    expect(result.existingCover).toBe(12500000);
    expect(result.activePolicyCount).toBe(2);
    expect(result.additionalCover).toBe(5713000);
  });
});

describe('reporting helpers', () => {
  const state = {
    budgets: [
      { id: 'b1', month: '2026-12', category: 'Groceries', limit: 9000 },
      { id: 'b2', month: '2026-12', category: 'Food', limit: 3000 },
      { id: 'b3', month: '2026-11', category: 'Groceries', limit: 8000 },
    ],
    transactions: [
      { id: 't1', title: 'Salary', type: 'income' as const, amount: 85000, date: '2026-12-01', category: 'Salary' },
      { id: 't2', title: 'Groceries', type: 'expense' as const, amount: 5000, date: '2026-12-05', category: 'Groceries' },
      { id: 't3', title: 'More groceries', type: 'expense' as const, amount: 4500, date: '2026-12-18', category: 'Groceries' },
      { id: 't4', title: 'Dinner', type: 'expense' as const, amount: 2500, date: '2026-12-09', category: 'Food' },
      { id: 't5', title: 'Movies', type: 'expense' as const, amount: 1000, date: '2026-12-12', category: 'Entertainment' },
      { id: 't6', title: 'November salary', type: 'income' as const, amount: 85000, date: '2026-11-01', category: 'Salary' },
    ],
  };

  it('computes monthly totals and savings rate', () => {
    const totals = monthTotals(state.transactions, '2026-12');
    expect(totals).toMatchObject({ income: 85000, expenses: 13000, net: 72000 });
    expect(totals.savingsRate).toBeCloseTo(72000 / 85000, 6);
  });

  it('groups spending by category, sorted descending', () => {
    const categories = spendingByCategory(state.transactions, '2026-12');
    expect(categories.map((c) => c.category)).toEqual(['Groceries', 'Food', 'Entertainment']);
    expect(categories[0].amount).toBe(9500);
    expect(categories[0].share).toBeCloseTo(9500 / 13000, 6);
  });

  it('builds budget rows with over-budget flags and unbudgeted spending', () => {
    const summary = buildBudgetSummary(state, '2026-12');
    expect(summary.planned).toBe(12000);
    expect(summary.spentInBudgeted).toBe(12000);
    expect(summary.unbudgetedSpent).toBe(1000);
    expect(summary.totalSpent).toBe(13000);
    expect(summary.remaining).toBe(0);
    expect(summary.overCount).toBe(1);
    const groceries = summary.rows.find((r) => r.budget.category === 'Groceries');
    expect(groceries).toMatchObject({ spent: 9500, remaining: -500, over: true });
    expect(groceries?.progress).toBeCloseTo(9500 / 9000, 6);
  });

  it('creates a six-month cash-flow series', () => {
    const series = cashflowSeries(state.transactions, ['2026-11', '2026-12']);
    expect(series).toHaveLength(2);
    expect(series[0]).toMatchObject({ month: '2026-11', income: 85000, expenses: 0, savings: 85000 });
    expect(series[1]).toMatchObject({ month: '2026-12', income: 85000, expenses: 13000, savings: 72000 });
  });

  it('summarises net worth and goal progress', () => {
    const worth = summarizeNetWorth([
      { id: '1', name: 'Savings', type: 'Asset', kind: 'Savings account', balance: 185000 },
      { id: '2', name: 'Funds', type: 'Asset', kind: 'Investment', balance: 240000 },
      { id: '3', name: 'Card', type: 'Liability', kind: 'Credit card', balance: 48000 },
    ]);
    expect(worth).toEqual({ assets: 425000, liabilities: 48000, netWorth: 377000 });

    expect(goalProgress({ target: 100, saved: 40 })).toMatchObject({ progress: 0.4, remaining: 60, complete: false });
    expect(goalProgress({ target: 100, saved: 130 })).toMatchObject({ progress: 1.3, remaining: 0, complete: true });
    const pace = goalPace({ target: 60000, saved: 12000, targetDate: '2027-06-30' }, '2026-12-30');
    expect(pace).not.toBeNull();
    expect(pace?.monthsLeft).toBeGreaterThanOrEqual(6);
    expect(pace?.monthly).toBeGreaterThan(0);
    expect(goalPace({ target: 100, saved: 50 }, '2026-12-30')).toBeNull();
    expect(goalPace({ target: 60000, saved: 12000, targetDate: '2026-01-01' }, '2026-12-30')?.pastDue).toBe(true);
  });
});
