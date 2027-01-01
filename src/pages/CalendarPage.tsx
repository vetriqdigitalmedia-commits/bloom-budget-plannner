import { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Flag,
  HandCoins,
  ReceiptText,
  Shield,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react';
import type { Bill, InsurancePolicy, PageId } from '../types';
import { useBloom } from '../store/BloomProvider';
import { useFormat } from '../components/useFormat';
import { navigate } from '../lib/routing';
import { Badge, Button, Card, EmptyState, IconButton, PageHeader, SectionTitle, cx } from '../components/ui';
import {
  addDaysISO,
  addMonthsISO,
  formatDate,
  isValidISODate,
  monthEnd,
  monthStart,
  todayISO,
  toISODate,
} from '../lib/dates';
import { advanceDueDate } from '../lib/calc';

type CalKind = 'bill' | 'paycheck' | 'premium' | 'renewal' | 'goal';
type AgendaFilter = 'all' | 'bills' | 'paychecks' | 'insurance' | 'goals';

interface CalEvent {
  key: string;
  date: string;
  kind: CalKind;
  title: string;
  detail: string;
  amount?: number;
  page: PageId;
  paid?: boolean;
  projected?: boolean;
}

const KIND_META: Record<CalKind, { label: string; icon: LucideIcon; tone: 'primary' | 'success' | 'info' | 'warning' | 'accent' }> = {
  bill: { label: 'Bill', icon: ReceiptText, tone: 'warning' },
  paycheck: { label: 'Payday', icon: HandCoins, tone: 'success' },
  premium: { label: 'Insurance premium', icon: ShieldCheck, tone: 'info' },
  renewal: { label: 'Policy renewal', icon: Shield, tone: 'primary' },
  goal: { label: 'Goal deadline', icon: Flag, tone: 'accent' },
};

function billOccurrencesInMonth(bill: Bill, month: string): { date: string; paid: boolean; projected: boolean }[] {
  const start = monthStart(month);
  const end = monthEnd(month);
  if (bill.frequency === 'one-time' || bill.status === 'paid') {
    if (bill.due >= start && bill.due <= end) {
      return [{ date: bill.due, paid: bill.status === 'paid', projected: false }];
    }
    return [];
  }
  let cursor = bill.due >= start ? bill.due : advanceDueDate(bill.due, bill.frequency, addDaysISO(start, -1));
  const results: { date: string; paid: boolean; projected: boolean }[] = [];
  let guard = 0;
  while (cursor <= end && guard < 40) {
    results.push({ date: cursor, paid: false, projected: cursor !== bill.due });
    cursor = advanceDueDate(cursor, bill.frequency, cursor);
    guard += 1;
  }
  return results;
}

const PREMIUM_STEP: Record<string, number> = {
  monthly: 1,
  quarterly: 3,
  'half-yearly': 6,
  yearly: 12,
};

function premiumOccurrencesInMonth(policy: InsurancePolicy, month: string): string[] {
  if (policy.status !== 'active') return [];
  const step = PREMIUM_STEP[policy.paymentFrequency];
  if (!step || !isValidISODate(policy.startDate)) return [];
  const startMonthIndex = Number(policy.startDate.slice(0, 4)) * 12 + Number(policy.startDate.slice(5, 7)) - 1;
  const targetIndex = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;
  const diff = targetIndex - startMonthIndex;
  if (diff < 0 || diff % step !== 0) return [];
  const date = addMonthsISO(policy.startDate, diff);
  return date.slice(0, 7) === month ? [date] : [];
}

function eventsForMonth(
  state: ReturnType<typeof useBloom>['state'],
  month: string,
): CalEvent[] {
  const events: CalEvent[] = [];

  for (const bill of state.bills) {
    for (const occurrence of billOccurrencesInMonth(bill, month)) {
      events.push({
        key: `bill-${bill.id}-${occurrence.date}`,
        date: occurrence.date,
        kind: 'bill',
        title: bill.name,
        detail: occurrence.paid ? 'Paid' : occurrence.projected ? `${bill.category} · expected (recurring)` : `${bill.category} · due`,
        amount: bill.amount,
        page: 'bills',
        paid: occurrence.paid,
        projected: occurrence.projected,
      });
    }
  }

  for (const paycheck of state.paychecks) {
    if (paycheck.date.slice(0, 7) !== month) continue;
    events.push({
      key: `pay-${paycheck.id}`,
      date: paycheck.date,
      kind: 'paycheck',
      title: paycheck.source,
      detail: 'Payday',
      amount: paycheck.amount,
      page: 'income',
    });
  }

  for (const policy of state.policies) {
    for (const date of premiumOccurrencesInMonth(policy, month)) {
      events.push({
        key: `premium-${policy.id}-${date}`,
        date,
        kind: 'premium',
        title: `${policy.policyName} premium`,
        detail: `${policy.provider} · ${policy.policyNumber || 'No policy number'}`,
        amount: policy.premiumAmount,
        page: 'insurance',
      });
    }
    if (policy.renewalDate?.slice(0, 7) === month && (policy.status === 'active' || policy.status === 'lapsed')) {
      events.push({
        key: `renewal-${policy.id}`,
        date: policy.renewalDate,
        kind: 'renewal',
        title: `${policy.policyName} renewal`,
        detail: `${policy.provider} · ${policy.status === 'lapsed' ? 'Lapsed policy' : 'Renewal due'}`,
        page: 'insurance',
      });
    }
  }

  for (const goal of state.goals) {
    if (goal.targetDate?.slice(0, 7) !== month) continue;
    const remaining = Math.max(0, goal.target - goal.saved);
    events.push({
      key: `goal-${goal.id}`,
      date: goal.targetDate,
      kind: 'goal',
      title: `${goal.name} target date`,
      detail: remaining > 0 ? 'Savings goal deadline' : 'Goal completed',
      amount: remaining,
      page: 'goals',
    });
  }

  return events.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
}

const WEEKDAY_REF = ['2024-01-01', '2024-01-02', '2024-01-03', '2024-01-04', '2024-01-05', '2024-01-06', '2024-01-07'];

export function CalendarPage() {
  const { state } = useBloom();
  const { money } = useFormat();
  const locale = state.settings.locale;
  const today = todayISO();
  const currentMonth = today.slice(0, 7);

  const [month, setMonth] = useState(currentMonth);
  const [selectedDate, setSelectedDate] = useState(today);
  const [agendaFilter, setAgendaFilter] = useState<AgendaFilter>('all');

  useEffect(() => {
    setSelectedDate(month === currentMonth ? today : `${month}-01`);
  }, [month, currentMonth, today]);

  const events = useMemo(() => eventsForMonth(state, month), [state, month]);
  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalEvent[]>();
    for (const event of events) {
      const list = map.get(event.date);
      if (list) list.push(event);
      else map.set(event.date, [event]);
    }
    return map;
  }, [events]);

  const grid = useMemo(() => {
    const year = Number(month.slice(0, 4));
    const monthIndex = Number(month.slice(5, 7)) - 1;
    const first = new Date(year, monthIndex, 1);
    const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
    const leading = (first.getDay() + 6) % 7;
    const cells = Math.ceil((leading + daysInMonth) / 7) * 7;
    const result: { date: string; inMonth: boolean }[] = [];
    for (let index = 0; index < cells; index += 1) {
      const date = new Date(year, monthIndex, 1 - leading + index);
      result.push({ date: toISODate(date), inMonth: date.getMonth() === monthIndex });
    }
    return result;
  }, [month]);

  const weekdays = useMemo(
    () => WEEKDAY_REF.map((iso) => formatDate(iso, locale, { weekday: 'short' })),
    [locale],
  );

  const shiftMonth = (delta: number) => {
    const year = Number(month.slice(0, 4));
    const monthIndex = Number(month.slice(5, 7)) - 1 + delta;
    const date = new Date(year, monthIndex, 1);
    setMonth(`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`);
  };

  const monthTitle = formatDate(monthStart(month), locale, { month: 'long', year: 'numeric' });

  const monthTotals = useMemo(() => {
    let billsAmount = 0;
    let billsCount = 0;
    let payAmount = 0;
    let payCount = 0;
    let premiumAmount = 0;
    let premiumCount = 0;
    let renewalCount = 0;
    let goalCount = 0;
    for (const event of events) {
      if (event.kind === 'bill') {
        billsCount += 1;
        if (!event.paid) billsAmount += event.amount ?? 0;
      } else if (event.kind === 'paycheck') {
        payCount += 1;
        payAmount += event.amount ?? 0;
      } else if (event.kind === 'premium') {
        premiumCount += 1;
        premiumAmount += event.amount ?? 0;
      } else if (event.kind === 'renewal') renewalCount += 1;
      else if (event.kind === 'goal') goalCount += 1;
    }
    return { billsAmount, billsCount, payAmount, payCount, premiumAmount, premiumCount, renewalCount, goalCount };
  }, [events]);

  const selectedEvents = eventsByDate.get(selectedDate) ?? [];

  const agenda = useMemo(() => {
    return events.filter((event) => {
      if (agendaFilter === 'all') return true;
      if (agendaFilter === 'bills') return event.kind === 'bill';
      if (agendaFilter === 'paychecks') return event.kind === 'paycheck';
      if (agendaFilter === 'insurance') return event.kind === 'premium' || event.kind === 'renewal';
      return event.kind === 'goal';
    });
  }, [events, agendaFilter]);

  const goToEvent = (event: CalEvent) => {
    navigate(event.page);
  };

  return (
    <div className="page">
      <PageHeader
        title="Money Calendar"
        description="See bills, paydays, premiums, renewals and goal deadlines by date."
        actions={
          <div className="month-bar-right">
            <Button variant="secondary" onClick={() => { setMonth(currentMonth); setSelectedDate(today); }}>
              Today
            </Button>
          </div>
        }
      />

      <div className="stat-grid stat-grid-4">
        <div className="mini-stat mini-stat-warning">
          <span className="mini-stat-label">Bills left this month</span>
          <strong>{money(monthTotals.billsAmount)}</strong>
          <span className="mini-stat-hint">{monthTotals.billsCount} bill occurrence{monthTotals.billsCount === 1 ? '' : 's'} in {monthTitle}</span>
        </div>
        <div className="mini-stat mini-stat-success">
          <span className="mini-stat-label">Paydays</span>
          <strong>{money(monthTotals.payAmount)}</strong>
          <span className="mini-stat-hint">{monthTotals.payCount} paycheck{monthTotals.payCount === 1 ? '' : 's'} scheduled</span>
        </div>
        <div className="mini-stat mini-stat-info">
          <span className="mini-stat-label">Insurance premiums</span>
          <strong>{money(monthTotals.premiumAmount)}</strong>
          <span className="mini-stat-hint">{monthTotals.premiumCount} premium{monthTotals.premiumCount === 1 ? '' : 's'} due</span>
        </div>
        <div className="mini-stat mini-stat-primary">
          <span className="mini-stat-label">Renewals & goal deadlines</span>
          <strong>{monthTotals.renewalCount + monthTotals.goalCount}</strong>
          <span className="mini-stat-hint">{monthTotals.renewalCount} renewal{monthTotals.renewalCount === 1 ? '' : 's'} · {monthTotals.goalCount} goal deadline{monthTotals.goalCount === 1 ? '' : 's'}</span>
        </div>
      </div>

      <Card className="calendar-card">
        <div className="calendar-head">
          <div className="calendar-title-wrap">
            <IconButton label="Previous month" variant="secondary" size="sm" onClick={() => shiftMonth(-1)}>
              <ChevronLeft size={17} />
            </IconButton>
            <h2 className="calendar-title">{monthTitle}</h2>
            <IconButton label="Next month" variant="secondary" size="sm" onClick={() => shiftMonth(1)}>
              <ChevronRight size={17} />
            </IconButton>
          </div>
          <div className="calendar-legend" aria-label="Event types">
            {(Object.keys(KIND_META) as CalKind[]).map((kind) => (
              <span key={kind} className={`cal-legend-item cal-legend-${kind}`}>
                <span className="legend-dot" aria-hidden="true" /> {KIND_META[kind].label}
              </span>
            ))}
          </div>
        </div>

        <div className="calendar-grid-wrap">
          <div className="calendar-grid" role="grid" aria-label={`Calendar for ${monthTitle}`}>
            <div className="calendar-row calendar-row-head" role="row">
              {weekdays.map((day) => (
                <div key={day} className="calendar-weekday" role="columnheader">{day}</div>
              ))}
            </div>
            {Array.from({ length: grid.length / 7 }, (_, weekIndex) => (
              <div className="calendar-row" role="row" key={weekIndex}>
                {grid.slice(weekIndex * 7, weekIndex * 7 + 7).map((cell) => {
                  const dayEvents = eventsByDate.get(cell.date) ?? [];
                  const isToday = cell.date === today;
                  const isSelected = cell.date === selectedDate;
                  const dayNumber = Number(cell.date.slice(8, 10));
                  return (
                    <button
                      key={cell.date}
                      type="button"
                      role="gridcell"
                      className={cx(
                        'calendar-cell',
                        !cell.inMonth && 'is-outside',
                        isToday && 'is-today',
                        isSelected && 'is-selected',
                      )}
                      aria-selected={isSelected}
                      aria-label={`${formatDate(cell.date, locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}, ${dayEvents.length} event${dayEvents.length === 1 ? '' : 's'}`}
                      onClick={() => setSelectedDate(cell.date)}
                    >
                      <span className="calendar-day">
                        <span className="calendar-day-num">{dayNumber}</span>
                        {isToday && <span className="calendar-today-tag">Today</span>}
                      </span>
                      <span className="calendar-events">
                        {dayEvents.slice(0, 2).map((event) => {
                          const Icon = KIND_META[event.kind].icon;
                          return (
                            <span
                              key={event.key}
                              className={cx('cal-chip', `cal-chip-${event.kind}`, event.paid && 'is-paid')}
                            >
                              <Icon size={12} aria-hidden="true" />
                              <span className="cal-chip-text">{event.title}</span>
                              {event.amount !== undefined && event.kind !== 'goal' && (
                                <span className="cal-chip-amt">{money(event.amount, { compact: true })}</span>
                              )}
                            </span>
                          );
                        })}
                        {dayEvents.length > 2 && <span className="cal-more">+{dayEvents.length - 2} more</span>}
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </Card>

      <div className="dash-grid dash-grid-calendar">
        <Card className="day-panel">
          <SectionTitle
            title={formatDate(selectedDate, locale, { weekday: 'long', day: 'numeric', month: 'long' })}
            subtitle={
              selectedEvents.length === 0
                ? 'Nothing scheduled on this day.'
                : `${selectedEvents.length} event${selectedEvents.length === 1 ? '' : 's'} scheduled`
            }
            action={
              selectedDate !== today && (
                <Button variant="ghost" size="sm" onClick={() => setSelectedDate(today)}>
                  Select today
                </Button>
              )
            }
          />
          {selectedEvents.length === 0 ? (
            <EmptyState
              compact
              icon={<CalendarDays size={22} />}
              title="A clear day"
              description="No bills, paydays, premiums or goal deadlines fall on this date."
            />
          ) : (
            <ul className="day-event-list">
              {selectedEvents.map((event) => {
                const Icon = KIND_META[event.kind].icon;
                return (
                  <li key={event.key}>
                    <button type="button" className={`day-event cal-chip-${event.kind}`} onClick={() => goToEvent(event)}>
                      <span className="day-event-icon" aria-hidden="true"><Icon size={17} /></span>
                      <span className="day-event-text">
                        <strong>{event.title}</strong>
                        <span>{event.detail}</span>
                      </span>
                      <span className="day-event-side">
                        {event.amount !== undefined && event.kind !== 'goal' && <strong>{money(event.amount)}</strong>}
                        {event.amount !== undefined && event.kind === 'goal' && <strong>{money(event.amount)} left</strong>}
                        <Badge tone={KIND_META[event.kind].tone}>{KIND_META[event.kind].label}</Badge>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card className="agenda-card">
          <SectionTitle title="Month agenda" subtitle={`Everything on the calendar in ${monthTitle}`} />
          <div className="chip-row chip-row-tight" role="group" aria-label="Filter agenda">
            {(
              [
                ['all', 'All'],
                ['bills', 'Bills'],
                ['paychecks', 'Paydays'],
                ['insurance', 'Insurance'],
                ['goals', 'Goals'],
              ] as [AgendaFilter, string][]
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={`filter-chip ${agendaFilter === value ? 'is-active' : ''}`}
                aria-pressed={agendaFilter === value}
                onClick={() => setAgendaFilter(value)}
              >
                {label}
              </button>
            ))}
          </div>
          {agenda.length === 0 ? (
            <EmptyState
              compact
              icon={<Bell size={22} />}
              title="Nothing here for this month"
              description={
                agendaFilter === 'all'
                  ? 'Add bills, paychecks, insurance policies or goal deadlines to fill your calendar.'
                  : 'No events of this type fall in the selected month.'
              }
            />
          ) : (
            <ul className="agenda-list">
              {agenda.map((event) => {
                const Icon = KIND_META[event.kind].icon;
                return (
                  <li key={event.key}>
                    <button type="button" className="agenda-item" onClick={() => goToEvent(event)}>
                      <span className="agenda-date" aria-hidden="true">
                        <strong>{event.date.slice(8, 10)}</strong>
                        <span>{formatDate(event.date, locale, { weekday: 'short' })}</span>
                      </span>
                      <span className={`agenda-icon cal-chip-${event.kind}`} aria-hidden="true"><Icon size={15} /></span>
                      <span className="agenda-text">
                        <strong>{event.title}</strong>
                        <span>{event.detail}</span>
                      </span>
                      {event.amount !== undefined && event.kind !== 'goal' && (
                        <strong className={cx('agenda-amount', event.kind === 'paycheck' && 'amount-in')}>{money(event.amount)}</strong>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
