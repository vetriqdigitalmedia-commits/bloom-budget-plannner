import type { BloomState, NotificationItem, NotificationKind, PageId } from '../types';
import { nextPremiumDate } from './calc';
import { LIMITS } from './constants';
import { daysBetween, formatDate, todayISO } from './dates';
import { clamp, formatMoney, uid } from './format';

export interface ReminderCandidate {
  kind: NotificationKind;
  title: string;
  body: string;
  page: PageId;
  sourceId: string;
  dedupeKey: string;
  isDemo?: boolean;
}

/**
 * Works out which reminders should exist right now: upcoming bills (within the
 * bill's own reminder window or the global lead time), bills due today, overdue
 * bills, insurance premiums due soon, and policy renewals.
 */
export function buildReminderCandidates(state: BloomState, today = todayISO()): ReminderCandidate[] {
  const candidates: ReminderCandidate[] = [];
  const { leadDays, billReminders, premiumReminders, renewalReminders } = state.notificationSettings;
  const lead = clamp(Math.round(leadDays), LIMITS.leadDays.min, LIMITS.leadDays.max);
  const locale = state.settings.locale;
  const money = (amount: number) => formatMoney(amount, state.settings);
  const date = (iso: string) => formatDate(iso, locale);

  if (billReminders) {
    for (const bill of state.bills) {
      if (bill.status === 'paid') continue;
      const days = daysBetween(today, bill.due);
      const billLead =
        typeof bill.reminderDays === 'number' && Number.isFinite(bill.reminderDays)
          ? clamp(Math.round(bill.reminderDays), 0, 60)
          : lead;
      if (days < 0) {
        const late = Math.abs(days);
        candidates.push({
          kind: 'bill-overdue',
          title: `Overdue: ${bill.name}`,
          body: `${money(bill.amount)} was due on ${date(bill.due)} — ${late} day${late === 1 ? '' : 's'} ago.`,
          page: 'bills',
          sourceId: bill.id,
          dedupeKey: `bill:${bill.id}:${bill.due}:overdue`,
          isDemo: bill.isDemo,
        });
      } else if (days === 0) {
        candidates.push({
          kind: 'bill-today',
          title: `Due today: ${bill.name}`,
          body: `${money(bill.amount)} is due today (${date(bill.due)}).`,
          page: 'bills',
          sourceId: bill.id,
          dedupeKey: `bill:${bill.id}:${bill.due}:today`,
          isDemo: bill.isDemo,
        });
      } else if (days <= billLead) {
        candidates.push({
          kind: 'bill-due',
          title: `${bill.name} is due in ${days} day${days === 1 ? '' : 's'}`,
          body: `${money(bill.amount)} is due on ${date(bill.due)}.`,
          page: 'bills',
          sourceId: bill.id,
          dedupeKey: `bill:${bill.id}:${bill.due}:upcoming`,
          isDemo: bill.isDemo,
        });
      }
    }
  }

  for (const policy of state.policies) {
    if (policy.status !== 'active') continue;

    if (premiumReminders) {
      const next = nextPremiumDate(policy, today);
      if (next) {
        const days = daysBetween(today, next);
        const label = `${policy.policyName}${policy.policyNumber ? ` (${policy.policyNumber})` : ''}`;
        if (days === 0) {
          candidates.push({
            kind: 'premium-due',
            title: `Premium due today: ${policy.policyName}`,
            body: `${money(policy.premiumAmount)} premium for ${policy.provider || 'your insurer'} is due today. Policy ${label}.`,
            page: 'insurance',
            sourceId: policy.id,
            dedupeKey: `policy:${policy.id}:premium:${next}`,
            isDemo: policy.isDemo,
          });
        } else if (days > 0 && days <= lead) {
          candidates.push({
            kind: 'premium-due',
            title: `Premium due in ${days} day${days === 1 ? '' : 's'}: ${policy.policyName}`,
            body: `${money(policy.premiumAmount)} premium for ${policy.provider || 'your insurer'} is due on ${date(next)}.`,
            page: 'insurance',
            sourceId: policy.id,
            dedupeKey: `policy:${policy.id}:premium:${next}`,
            isDemo: policy.isDemo,
          });
        }
      }
    }

    if (renewalReminders && /^\d{4}-\d{2}-\d{2}$/.test(policy.renewalDate ?? '')) {
      const days = daysBetween(today, policy.renewalDate);
      // Renewals get at least a 30-day heads-up, or the user's lead time if longer.
      const window = Math.max(lead, LIMITS.renewalWindowMin);
      if (days < 0) {
        candidates.push({
          kind: 'renewal-due',
          title: `Renewal date passed: ${policy.policyName}`,
          body: `The renewal date ${date(policy.renewalDate)} has passed. Update the renewal date or check the policy status.`,
          page: 'insurance',
          sourceId: policy.id,
          dedupeKey: `policy:${policy.id}:renewal:${policy.renewalDate}:passed`,
          isDemo: policy.isDemo,
        });
      } else if (days === 0) {
        candidates.push({
          kind: 'renewal-due',
          title: `Renewal due today: ${policy.policyName}`,
          body: `${policy.policyName} with ${policy.provider || 'your insurer'} is up for renewal today.`,
          page: 'insurance',
          sourceId: policy.id,
          dedupeKey: `policy:${policy.id}:renewal:${policy.renewalDate}`,
          isDemo: policy.isDemo,
        });
      } else if (days <= window) {
        candidates.push({
          kind: 'renewal-due',
          title: `Renewal coming up: ${policy.policyName}`,
          body: `${policy.policyName} with ${policy.provider || 'your insurer'} renews on ${date(policy.renewalDate)} (in ${days} day${days === 1 ? '' : 's'}).`,
          page: 'insurance',
          sourceId: policy.id,
          dedupeKey: `policy:${policy.id}:renewal:${policy.renewalDate}`,
          isDemo: policy.isDemo,
        });
      }
    }
  }

  return candidates;
}

export interface GeneratedNotifications {
  state: BloomState;
  added: NotificationItem[];
}

/**
 * Adds any new due/overdue reminders to the notification history exactly once.
 * Returns the same state object when nothing new is due, so callers can use it
 * safely inside React effects.
 */
export function generateDueNotifications(
  state: BloomState,
  today = todayISO(),
  now = new Date().toISOString(),
): GeneratedNotifications {
  const candidates = buildReminderCandidates(state, today);
  const fired = new Set(state.notificationSettings.firedKeys);
  const existing = new Set(state.notifications.map((item) => item.dedupeKey));
  const fresh: NotificationItem[] = [];

  for (const candidate of candidates) {
    if (fired.has(candidate.dedupeKey) || existing.has(candidate.dedupeKey)) continue;
    fired.add(candidate.dedupeKey);
    existing.add(candidate.dedupeKey);
    fresh.push({
      id: uid('ntf'),
      kind: candidate.kind,
      title: candidate.title,
      body: candidate.body,
      createdAt: now,
      read: false,
      page: candidate.page,
      sourceId: candidate.sourceId,
      dedupeKey: candidate.dedupeKey,
      isDemo: candidate.isDemo,
    });
  }

  if (fresh.length === 0) return { state, added: [] };

  // Keep history bounded: newest 300 notifications. Fired keys keep a longer memory.
  const notifications = [...fresh, ...state.notifications]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 300);
  const firedKeys = [...fired].slice(-600);

  return {
    state: {
      ...state,
      notifications,
      notificationSettings: { ...state.notificationSettings, firedKeys },
    },
    added: fresh,
  };
}

export function unreadNotificationCount(notifications: NotificationItem[]): number {
  return notifications.reduce((count, item) => count + (item.read ? 0 : 1), 0);
}
