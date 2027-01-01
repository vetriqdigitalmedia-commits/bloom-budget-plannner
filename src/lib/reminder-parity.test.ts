import { describe, expect, it } from 'vitest';
import type { Bill, InsurancePolicy } from '../types';
import { buildReminderCandidates } from './reminders';
import { createEmptyState } from './state';
import {
  buildServerReminderCandidates,
  formatDateServer,
  formatMoneyServer,
  parseFiredKeys,
  todayISO as serverTodayISO,
  type ReminderBillRow,
  type ReminderPolicyRow,
} from '../../supabase/functions/send-reminders/candidates';

const TODAY = '2026-12-30';

function bill(overrides: Partial<Bill> & { id: string }): Bill {
  return {
    name: 'Bill',
    amount: 1000,
    due: TODAY,
    category: 'Custom',
    frequency: 'monthly',
    status: 'unpaid',
    ...overrides,
  };
}

function policy(overrides: Partial<InsurancePolicy> & { id: string }): InsurancePolicy {
  return {
    policyName: 'Term Plan',
    provider: 'HDFC Life',
    policyNumber: 'TL-1',
    policyType: 'Term',
    premiumAmount: 12000,
    paymentFrequency: 'yearly',
    coverageAmount: 10000000,
    nominee: 'Ananya',
    startDate: '2024-01-01',
    renewalDate: '2027-06-30',
    status: 'active',
    ...overrides,
  };
}

const toBillRow = (item: Bill): ReminderBillRow => ({
  id: item.id,
  name: item.name,
  amount: item.amount,
  due_date: item.due,
  status: item.status,
  reminder_days: item.reminderDays ?? null,
  is_demo: item.isDemo === true,
});

const toPolicyRow = (item: InsurancePolicy): ReminderPolicyRow => ({
  id: item.id,
  policy_name: item.policyName,
  provider: item.provider,
  policy_number: item.policyNumber,
  payment_frequency: item.paymentFrequency,
  premium_amount: item.premiumAmount,
  start_date: item.startDate,
  renewal_date: item.renewalDate,
  status: item.status,
  is_demo: item.isDemo === true,
});

/**
 * The Edge Function must produce byte-for-byte identical reminder copy and
 * dedupe keys to the in-app generator, otherwise a closed-app push and the
 * notification history entry would disagree (or duplicate).
 */
describe('reminder parity between the app and the send-reminders function', () => {
  it('matches titles, bodies, pages, sources and dedupe keys across bills, premiums and renewals', () => {
    const state = createEmptyState();
    state.notificationSettings.leadDays = 7;
    state.bills = [
      bill({ id: 'overdue', name: 'Electricity', due: '2026-12-28', amount: 1850 }),
      bill({ id: 'today', name: 'Mobile', due: '2026-12-30', amount: 599 }),
      bill({ id: 'soon', name: 'Internet', due: '2027-01-04', amount: 999.5, isDemo: true }),
      bill({ id: 'later', name: 'Rent', due: '2027-02-15', amount: 22000 }),
      bill({ id: 'paid', name: 'Water', due: '2026-12-28', status: 'paid' }),
      bill({ id: 'custom-lead', name: 'Loan EMI', due: '2027-01-09', reminderDays: 12 }),
      bill({ id: 'zero-lead', name: 'Gym', due: '2026-12-31', reminderDays: 0 }),
    ];
    state.policies = [
      policy({ id: 'prem-today', policyName: 'Jeevan Anand', provider: 'LIC', policyNumber: '', paymentFrequency: 'monthly', startDate: '2026-12-30', renewalDate: '2027-08-01' }),
      policy({ id: 'prem-soon', policyName: 'Term Plan', provider: '', paymentFrequency: 'quarterly', startDate: '2026-10-02', renewalDate: '2027-08-01', premiumAmount: 2500.25 }),
      policy({ id: 'renew-today', policyName: 'Health Plus', provider: 'Star', startDate: '2024-12-30', renewalDate: '2026-12-30' }),
      policy({ id: 'renew-soon', policyName: 'Critical Care', provider: 'ICICI', startDate: '2025-01-15', renewalDate: '2027-01-15' }),
      policy({ id: 'renew-passed', policyName: 'Old Cover', provider: 'Max', startDate: '2020-01-01', renewalDate: '2026-11-01' }),
      policy({ id: 'single', policyName: 'Single Premium', paymentFrequency: 'single', startDate: '2020-01-01', renewalDate: '2028-01-01' }),
      policy({ id: 'lapsed', policyName: 'Lapsed Plan', status: 'lapsed', paymentFrequency: 'monthly', startDate: '2026-12-01', renewalDate: '2026-12-30' }),
    ];

    const client = buildReminderCandidates(state, TODAY).map((item) => ({
      kind: item.kind,
      title: item.title,
      body: item.body,
      page: item.page,
      sourceId: item.sourceId,
      dedupeKey: item.dedupeKey,
      isDemo: item.isDemo === true,
    }));
    const server = buildServerReminderCandidates({
      today: TODAY,
      format: { currency: state.settings.currency, locale: state.settings.locale },
      settings: {
        lead_days: state.notificationSettings.leadDays,
        bill_reminders: state.notificationSettings.billReminders,
        premium_reminders: state.notificationSettings.premiumReminders,
        renewal_reminders: state.notificationSettings.renewalReminders,
        fired_keys: [],
      },
      bills: state.bills.map(toBillRow),
      policies: state.policies.map(toPolicyRow),
    });

    expect(client.length).toBeGreaterThan(7);
    expect(server).toEqual(client);
    // Spot-check that both overdue bills, renewals, and premiums are represented.
    const kinds = new Set(server.map((item) => item.kind));
    expect(kinds).toEqual(new Set(['bill-overdue', 'bill-today', 'bill-due', 'premium-due', 'renewal-due']));
  });

  it('matches copy across currencies, locales and reminder toggles', () => {
    const locales = [
      ['INR', 'en-IN'],
      ['USD', 'en-US'],
      ['EUR', 'en-GB'],
      ['AED', 'en-US'],
    ] as const;

    for (const [currency, locale] of locales) {
      for (const [billReminders, premiumReminders, renewalReminders] of [
        [true, true, true],
        [false, true, true],
        [true, false, true],
        [true, true, false],
      ] as const) {
        const state = createEmptyState();
        state.settings.currency = currency;
        state.settings.locale = locale;
        state.notificationSettings.leadDays = 0;
        state.notificationSettings.billReminders = billReminders;
        state.notificationSettings.premiumReminders = premiumReminders;
        state.notificationSettings.renewalReminders = renewalReminders;
        state.bills = [
          bill({ id: 'b1', name: 'Rent', due: '2026-12-29', amount: 1234.5 }),
          bill({ id: 'b2', name: 'Power', due: TODAY, amount: 80 }),
          bill({ id: 'b3', name: 'Phone', due: '2027-01-02', amount: 45.75 }),
        ];
        state.policies = [
          policy({ id: 'p1', policyName: 'Shield', provider: 'Acme', paymentFrequency: 'monthly', startDate: '2026-11-30', renewalDate: '2027-01-25' }),
        ];

        const client = buildReminderCandidates(state, TODAY).map((item) => ({
          kind: item.kind,
          title: item.title,
          body: item.body,
          page: item.page,
          sourceId: item.sourceId,
          dedupeKey: item.dedupeKey,
          isDemo: item.isDemo === true,
        }));
        const server = buildServerReminderCandidates({
          today: TODAY,
          format: { currency, locale },
          settings: {
            lead_days: 0,
            bill_reminders: billReminders,
            premium_reminders: premiumReminders,
            renewal_reminders: renewalReminders,
          },
          bills: state.bills.map(toBillRow),
          policies: state.policies.map(toPolicyRow),
        });
        expect(server, `${currency}/${locale} ${[billReminders, premiumReminders, renewalReminders].join('/')}`).toEqual(client);
      }
    }
  });

  it('formats money and dates identically to the client helpers', () => {
    expect(formatMoneyServer(1850, { currency: 'INR', locale: 'en-IN' })).toContain('1,850');
    expect(formatMoneyServer(999.5, { currency: 'USD', locale: 'en-US' })).toBe('$999.50');
    expect(formatMoneyServer(2500, { currency: 'INR', locale: 'en-IN' })).toContain('2,500');
    expect(formatDateServer('2026-12-30', 'en-IN')).toBe('30 Dec 2026');
    expect(formatDateServer('2027-01-04', 'en-US')).toBe('Jan 4, 2027');
    expect(formatDateServer('not-a-date', 'en-US')).toBe('not-a-date');
  });

  it('parses fired_keys defensively and derives the UTC calendar date', () => {
    expect(parseFiredKeys(['a', 1, null, 'b'])).toEqual(['a', 'b']);
    expect(parseFiredKeys('["x","y"]')).toEqual(['x', 'y']);
    expect(parseFiredKeys('not json')).toEqual([]);
    expect(parseFiredKeys({})).toEqual([]);
    expect(serverTodayISO(new Date('2026-12-30T23:59:59.000Z'))).toBe('2026-12-30');
    expect(serverTodayISO(new Date('2027-01-01T00:00:00.000Z'))).toBe('2027-01-01');
  });
});
