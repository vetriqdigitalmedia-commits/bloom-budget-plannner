import type { BloomState, Transaction } from '../types';
import { annualPremium, calculateSip, goalProgress, nextPremiumDate, sortBillsByDue } from './calc';
import { BILL_FREQUENCIES, INSURANCE_FREQUENCIES, POLICY_STATUSES } from './constants';
import { todayISO } from './dates';
import { round2 } from './format';

export type CsvCell = string | number | null | undefined;

/** RFC-4180-style escaping; also neutralises leading formula characters. */
export function csvEscape(value: CsvCell): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  // Protect spreadsheet users from CSV injection via user-entered text.
  if (/^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function toCsv(rows: CsvCell[][]): string {
  return rows.map((row) => row.map(csvEscape).join(',')).join('\r\n');
}

export function downloadFile(filename: string, content: string, mime: string): boolean {
  try {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    return true;
  } catch {
    return false;
  }
}

export function downloadCsv(filename: string, rows: CsvCell[][]): boolean {
  // The BOM helps Excel detect UTF-8 (₹, €, names with accents).
  return downloadFile(filename, `\uFEFF${toCsv(rows)}`, 'text/csv;charset=utf-8');
}

export function downloadJson(filename: string, content: string): boolean {
  return downloadFile(filename, content, 'application/json;charset=utf-8');
}

export function csvFilename(name: string, today = todayISO()): string {
  return `bloom-${name}-${today}.csv`;
}

const money = (value: number) => round2(value).toFixed(2);

export function transactionsCsv(transactions: Transaction[]): CsvCell[][] {
  return [
    ['Date', 'Description', 'Type', 'Category', 'Amount', 'Note'],
    ...transactions.map((t) => [t.date, t.title, t.type, t.category, money(t.amount), t.note ?? '']),
  ];
}

export function budgetsCsv(state: BloomState): CsvCell[][] {
  return [
    ['Month', 'Category', 'Monthly limit'],
    ...[...state.budgets]
      .sort((a, b) => a.month.localeCompare(b.month) || a.category.localeCompare(b.category))
      .map((b) => [b.month, b.category, money(b.limit)]),
  ];
}

export function envelopesCsv(state: BloomState): CsvCell[][] {
  return [
    ['Envelope', 'Set aside', 'Used', 'Remaining'],
    ...state.envelopes.map((e) => [e.category, money(e.amount), money(e.used), money(Math.max(0, e.amount - e.used))]),
  ];
}

export function paychecksCsv(state: BloomState): CsvCell[][] {
  return [
    ['Pay date', 'Source', 'Expected amount'],
    ...[...state.paychecks].sort((a, b) => a.date.localeCompare(b.date)).map((p) => [p.date, p.source, money(p.amount)]),
  ];
}

export function billsCsv(state: BloomState): CsvCell[][] {
  const frequencyLabel = (value: string) => BILL_FREQUENCIES.find((f) => f.value === value)?.label ?? value;
  return [
    ['Name', 'Category', 'Frequency', 'Due date', 'Amount', 'Status', 'Reminder days', 'Last paid', 'Notes'],
    ...sortBillsByDue(state.bills).map((b) => [
      b.name,
      b.category,
      frequencyLabel(b.frequency),
      b.due,
      money(b.amount),
      b.status,
      b.reminderDays ?? '',
      b.lastPaidDate ?? '',
      b.notes ?? '',
    ]),
  ];
}

export function goalsCsv(state: BloomState): CsvCell[][] {
  return [
    ['Goal', 'Target', 'Saved', 'Remaining', 'Progress %', 'Target date', 'Priority', 'Note'],
    ...state.goals.map((g) => {
      const progress = goalProgress(g);
      return [
        g.name,
        money(g.target),
        money(g.saved),
        money(progress.remaining),
        Math.round(progress.progress * 100),
        g.targetDate ?? '',
        g.priority ?? '',
        g.note ?? '',
      ];
    }),
  ];
}

export function debtsCsv(state: BloomState): CsvCell[][] {
  return [
    ['Debt', 'Balance', 'APR %', 'Minimum monthly payment', 'Estimated monthly interest'],
    ...state.debts.map((d) => [d.name, money(d.balance), d.apr, money(d.minimum), money(d.balance * (d.apr / 100 / 12))]),
  ];
}

export function accountsCsv(state: BloomState): CsvCell[][] {
  return [
    ['Account', 'Type', 'Kind', 'Balance'],
    ...state.accounts.map((a) => [a.name, a.type, a.kind, money(a.balance)]),
  ];
}

export function sipPlansCsv(state: BloomState, today = todayISO()): CsvCell[][] {
  return [
    [
      'Plan',
      'Monthly investment',
      'Expected annual return %',
      'Duration (years)',
      'Annual step-up %',
      'Total invested (estimate)',
      'Estimated returns',
      'Estimated maturity value',
      'Start date',
    ],
    ...state.sipPlans.map((plan) => {
      const result = calculateSip({ ...plan, startDate: plan.startDate ?? today }, today);
      return [
        plan.name,
        money(plan.monthlyInvestment),
        plan.annualReturn,
        plan.years,
        plan.stepUpPct,
        money(result.invested),
        money(result.returns),
        money(result.maturity),
        plan.startDate ?? today,
      ];
    }),
  ];
}

export function policiesCsv(state: BloomState): CsvCell[][] {
  const frequency = (value: string) => INSURANCE_FREQUENCIES.find((f) => f.value === value)?.label ?? value;
  const status = (value: string) => POLICY_STATUSES.find((s) => s.value === value)?.label ?? value;
  return [
    [
      'Policy name',
      'Provider',
      'Policy number',
      'Type',
      'Premium amount',
      'Payment frequency',
      'Annualised premium',
      'Coverage amount',
      'Nominee',
      'Start date',
      'Renewal date',
      'Next premium date',
      'Status',
      'Notes',
    ],
    ...state.policies.map((p) => [
      p.policyName,
      p.provider,
      p.policyNumber,
      p.policyType,
      money(p.premiumAmount),
      frequency(p.paymentFrequency),
      p.paymentFrequency === 'single' ? '0.00' : money(annualPremium(p)),
      money(p.coverageAmount),
      p.nominee,
      p.startDate,
      p.renewalDate,
      p.status === 'active' ? (nextPremiumDate(p) ?? '') : '',
      status(p.status),
      p.notes ?? '',
    ]),
  ];
}

export function emergencyCsv(state: BloomState): CsvCell[][] {
  return [
    ['Date', 'Type', 'Amount', 'Note'],
    ...state.emergencyTransactions
      .slice()
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((t) => [t.date, t.type, money(t.amount), t.note ?? '']),
  ];
}
