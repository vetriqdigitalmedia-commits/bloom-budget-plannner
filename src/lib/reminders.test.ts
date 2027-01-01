import { describe, expect, it } from 'vitest';
import type { Bill, InsurancePolicy } from '../types';
import { buildReminderCandidates, generateDueNotifications, unreadNotificationCount } from './reminders';
import { createEmptyState } from './state';

const TODAY = '2026-12-30';
const NOW = '2026-12-30T09:00:00.000Z';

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

function baseState() {
  return createEmptyState();
}

describe('reminder engine', () => {
  it('creates upcoming, due-today, and overdue bill reminders', () => {
    const state = baseState();
    state.bills = [
      bill({ id: 'overdue', name: 'Electricity', due: '2026-12-28', amount: 1850 }),
      bill({ id: 'today', name: 'Mobile', due: '2026-12-30', amount: 599 }),
      bill({ id: 'soon', name: 'Internet', due: '2027-01-04', amount: 999 }),
      bill({ id: 'later', name: 'Rent', due: '2027-02-15', amount: 22000 }),
      bill({ id: 'paid', name: 'Water', due: '2026-12-28', status: 'paid' }),
    ];
    const candidates = buildReminderCandidates(state, TODAY);
    expect(candidates.map((c) => c.kind)).toEqual(['bill-overdue', 'bill-today', 'bill-due']);
    expect(candidates[0]).toMatchObject({
      sourceId: 'overdue',
      dedupeKey: 'bill:overdue:2026-12-28:overdue',
      page: 'bills',
    });
    expect(candidates[0].title).toBe('Overdue: Electricity');
    expect(candidates[1].dedupeKey).toBe('bill:today:2026-12-30:today');
    expect(candidates[2].dedupeKey).toBe('bill:soon:2027-01-04:upcoming');
    expect(candidates[2].title).toBe('Internet is due in 5 days');
  });

  it('honours per-bill reminder windows and the global lead time', () => {
    const state = baseState();
    state.notificationSettings.leadDays = 7;
    state.bills = [
      bill({ id: 'custom', name: 'Insurance', due: '2027-01-09', reminderDays: 12 }),
      bill({ id: 'global', name: 'Loan', due: '2027-01-09' }),
      bill({ id: 'zero', name: 'Zero lead', due: '2026-12-31', reminderDays: 0 }),
    ];
    const candidates = buildReminderCandidates(state, TODAY);
    expect(candidates.map((c) => c.sourceId)).toEqual(['custom']);

    // A zero-day reminder only fires on the due date itself, never the day before.
    state.notificationSettings.leadDays = 0;
    const zeroLead = buildReminderCandidates(state, TODAY);
    expect(zeroLead.map((c) => c.sourceId)).toEqual(['custom']);
    state.bills.push(bill({ id: 'one-day', name: 'Due tomorrow, zero lead', due: '2026-12-31', reminderDays: 0 }));
    expect(buildReminderCandidates(state, TODAY).map((c) => c.sourceId)).toEqual(['custom']);
    expect(buildReminderCandidates(state, '2026-12-31').some((c) => c.sourceId === 'one-day')).toBe(true);
  });

  it('respects reminder toggles', () => {
    const state = baseState();
    state.bills = [bill({ id: 'b1', due: TODAY })];
    state.policies = [policy({ id: 'p1', paymentFrequency: 'monthly', startDate: '2026-12-30', renewalDate: '2027-01-10' })];
    state.notificationSettings.billReminders = false;
    expect(buildReminderCandidates(state, TODAY).every((c) => !c.dedupeKey.startsWith('bill:'))).toBe(true);

    state.notificationSettings.billReminders = true;
    state.notificationSettings.premiumReminders = false;
    expect(buildReminderCandidates(state, TODAY).some((c) => c.kind === 'premium-due')).toBe(false);

    state.notificationSettings.premiumReminders = true;
    state.notificationSettings.renewalReminders = false;
    expect(buildReminderCandidates(state, TODAY).some((c) => c.kind === 'renewal-due')).toBe(false);
  });

  it('reminds about premiums for active policies only', () => {
    const state = baseState();
    state.notificationSettings.leadDays = 5;
    state.policies = [
      // Monthly policy: next premium on 2027-01-02 (3 days away).
      policy({ id: 'dueSoon', policyName: 'Jeevan Anand', paymentFrequency: 'monthly', startDate: '2026-11-02', renewalDate: '2027-06-01' }),
      // Quarterly policy: next premium 2027-02-20 (outside lead time).
      policy({ id: 'later', paymentFrequency: 'quarterly', startDate: '2026-11-20' }),
      // Single premium: no premium reminders.
      policy({ id: 'single', paymentFrequency: 'single', startDate: '2020-01-01' }),
      // Lapsed policy: never reminds.
      policy({ id: 'lapsed', status: 'lapsed', paymentFrequency: 'monthly', startDate: '2026-12-01', renewalDate: '2027-01-01' }),
    ];
    const premiums = buildReminderCandidates(state, TODAY).filter((c) => c.kind === 'premium-due');
    expect(premiums).toHaveLength(1);
    expect(premiums[0]).toMatchObject({
      sourceId: 'dueSoon',
      dedupeKey: 'policy:dueSoon:premium:2027-01-02',
      page: 'insurance',
      title: 'Premium due in 3 days: Jeevan Anand',
    });
  });

  it('warns about renewals at least 30 days ahead and when a renewal date has passed', () => {
    const state = baseState();
    state.notificationSettings.leadDays = 5;
    state.policies = [
      policy({ id: 'upcoming', policyName: 'Term Shield', renewalDate: '2027-01-25' }), // 26 days away
      policy({ id: 'today', policyName: 'Endowment', renewalDate: TODAY }),
      policy({ id: 'passed', policyName: 'Old Policy', renewalDate: '2026-12-01' }),
      policy({ id: 'far', policyName: 'Far Policy', renewalDate: '2027-03-01' }),
      policy({ id: 'lapsed', policyName: 'Lapsed', status: 'lapsed', renewalDate: '2027-01-10' }),
    ];
    const renewals = buildReminderCandidates(state, TODAY).filter((c) => c.kind === 'renewal-due');
    expect(renewals.map((c) => c.sourceId).sort()).toEqual(['passed', 'today', 'upcoming']);
    expect(renewals.find((c) => c.sourceId === 'upcoming')?.title).toBe('Renewal coming up: Term Shield');
    expect(renewals.find((c) => c.sourceId === 'today')?.title).toBe('Renewal due today: Endowment');
    expect(renewals.find((c) => c.sourceId === 'passed')?.dedupeKey).toBe('policy:passed:renewal:2026-12-01:passed');
  });

  it('adds each reminder exactly once, even after history is cleared', () => {
    const state = baseState();
    state.bills = [bill({ id: 'b1', name: 'Electricity', due: '2026-12-28' })];
    // Monthly policy: start 2026-12-29 → next premium 2027-01-29 (outside the 7-day lead);
    // renewal 2027-05-01 is far away. Only the overdue bill should notify.
    state.policies = [policy({ id: 'p1', paymentFrequency: 'monthly', startDate: '2026-12-29', renewalDate: '2027-05-01' })];
    const first = generateDueNotifications(state, TODAY, NOW);
    expect(first.added).toHaveLength(1);
    expect(first.added[0]).toMatchObject({ kind: 'bill-overdue', read: false, createdAt: NOW, dedupeKey: 'bill:b1:2026-12-28:overdue' });
    expect(first.state.notifications).toHaveLength(1);
    expect(first.state.notificationSettings.firedKeys).toContain('bill:b1:2026-12-28:overdue');

    const second = generateDueNotifications(first.state, TODAY, NOW);
    expect(second.added).toHaveLength(0);
    expect(second.state).toBe(first.state);

    // User deletes history; the same reminder must not pop back.
    const cleared = { ...first.state, notifications: [] };
    const third = generateDueNotifications(cleared, TODAY, NOW);
    expect(third.added).toHaveLength(0);
    expect(third.state).toBe(cleared);

    // Marking a recurring bill paid moves its due date, creating a new reminder key later.
    const paid = {
      ...first.state,
      bills: [{ ...first.state.bills[0], due: '2027-01-28' }],
    };
    const january = generateDueNotifications(paid, '2027-01-25', '2027-01-25T09:00:00.000Z');
    const billAlerts = january.added.filter((item) => item.kind === 'bill-due');
    expect(billAlerts).toHaveLength(1);
    expect(billAlerts[0]).toMatchObject({ dedupeKey: 'bill:b1:2027-01-28:upcoming' });
    // The January premium for p1 (next due 2027-01-29) enters its lead window too.
    expect(january.added.some((item) => item.kind === 'premium-due')).toBe(true);
  });

  it('keeps demo flags on generated reminders and counts unread items', () => {
    const state = baseState();
    state.bills = [bill({ id: 'demo-b', name: 'Demo bill', due: TODAY, isDemo: true })];
    const generated = generateDueNotifications(state, TODAY, NOW);
    expect(generated.added[0].isDemo).toBe(true);
    expect(unreadNotificationCount(generated.state.notifications)).toBe(1);
    const read = {
      ...generated.state,
      notifications: generated.state.notifications.map((item) => ({ ...item, read: true })),
    };
    expect(unreadNotificationCount(read.notifications)).toBe(0);
  });
});
