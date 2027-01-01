import { useMemo } from 'react';
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  CalendarClock,
  Check,
  CircleAlert,
  Flag,
  HeartPulse,
  PiggyBank,
  Plus,
  ReceiptText,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { useBloom } from '../store/BloomProvider';
import { useFormat } from '../components/useFormat';
import { useNavigate } from '../lib/routing';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  PageHeader,
  ProgressBar,
  SectionTitle,
  StatCard,
  cx,
} from '../components/ui';
import { DonutChart, GroupedBarChart, chartColor, groupOther } from '../components/charts';
import {
  addMonthsToMonth,
  currentMonthKey,
  formatDate,
  lastNMonths,
  monthLabel,
  shortMonthLabel,
  todayISO,
} from '../lib/dates';
import {
  billDueInfo,
  buildBudgetSummary,
  calculateCoverage,
  calculateEmergency,
  calculateSip,
  cashflowSeries,
  goalProgress,
  markBillPaidInList,
  monthTotals,
  sortBillsByDue,
  spendingByCategory,
  summarizeBills,
  summarizeNetWorth,
  totalGoalSavings,
} from '../lib/calc';
import { countRecords, totalRecordCount } from '../lib/state';

function greeting(hour: number): string {
  if (hour < 5) return 'Good evening';
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function dueTone(tone: 'overdue' | 'today' | 'soon' | 'later' | 'paid') {
  switch (tone) {
    case 'overdue':
      return 'danger' as const;
    case 'today':
      return 'warning' as const;
    case 'soon':
      return 'info' as const;
    case 'paid':
      return 'success' as const;
    default:
      return 'neutral' as const;
  }
}

export function DashboardPage() {
  const { state, update, loadSampleData, toast } = useBloom();
  const { money, compact, pct, settings } = useFormat();
  const navigate = useNavigate();
  const today = todayISO();
  const now = new Date();
  const locale = state.settings.locale;

  const month = currentMonthKey(today);
  const prevMonthKey = addMonthsToMonth(month, -1);

  const netWorth = useMemo(() => summarizeNetWorth(state.accounts), [state.accounts]);
  const totals = useMemo(() => monthTotals(state.transactions, month), [state.transactions, month]);
  const prevTotals = useMemo(() => monthTotals(state.transactions, prevMonthKey), [state.transactions, prevMonthKey]);
  const budget = useMemo(() => buildBudgetSummary(state, month), [state, month]);
  const emergency = useMemo(
    () => calculateEmergency(state.emergency, state.emergencyTransactions, today),
    [state.emergency, state.emergencyTransactions, today],
  );
  const billsSummary = useMemo(
    () => summarizeBills(state.bills, state.notificationSettings.leadDays, today),
    [state.bills, state.notificationSettings.leadDays, today],
  );
  const upcomingBills = useMemo(
    () => sortBillsByDue(state.bills.filter((bill) => bill.status !== 'paid')).slice(0, 4),
    [state.bills],
  );
  const cashflow = useMemo(
    () => cashflowSeries(state.transactions, lastNMonths(month, 6)),
    [state.transactions, month],
  );
  const spending = useMemo(() => spendingByCategory(state.transactions, month), [state.transactions, month]);
  const donutSegments = useMemo(
    () => groupOther(spending.map((item, index) => ({ label: item.category, value: item.amount, color: chartColor(index) })), 5),
    [spending],
  );
  const goals = useMemo(() => {
    const weight = { high: 0, medium: 1, low: 2 } as const;
    return [...state.goals].sort((a, b) => {
      const aDone = goalProgress(a).complete ? 1 : 0;
      const bDone = goalProgress(b).complete ? 1 : 0;
      return aDone - bDone || weight[a.priority ?? 'medium'] - weight[b.priority ?? 'medium'] || goalProgress(b).progress - goalProgress(a).progress;
    });
  }, [state.goals]);
  const goalTotals = useMemo(() => {
    const target = state.goals.reduce((sum, goal) => sum + Math.max(0, goal.target), 0);
    const saved = totalGoalSavings(state.goals);
    return { target, saved, progress: target > 0 ? saved / target : 0 };
  }, [state.goals]);
  const sipTotals = useMemo(() => {
    let maturity = 0;
    let invested = 0;
    for (const plan of state.sipPlans) {
      const result = calculateSip({ ...plan, startDate: plan.startDate ?? today }, today);
      maturity += result.maturity;
      invested += result.invested;
    }
    return { maturity, invested, count: state.sipPlans.length };
  }, [state.sipPlans, today]);
  const totalDebt = useMemo(() => state.debts.reduce((sum, debt) => sum + Math.max(0, debt.balance), 0), [state.debts]);
  const coverage = useMemo(
    () => calculateCoverage(state.coverage, totalDebt, state.policies),
    [state.coverage, totalDebt, state.policies],
  );

  const recordCount = totalRecordCount(countRecords(state));
  const hasAnything = recordCount > 0 || emergency.target > 0 || emergency.balance > 0;

  const displayName = state.displayName.trim() || 'there';
  const dateLine = formatDate(today, locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  const budgetPct = budget.planned > 0 ? budget.spentInBudgeted / budget.planned : 0;
  const incomeDelta = prevTotals.income > 0 ? (totals.income - prevTotals.income) / prevTotals.income : null;
  const expenseDelta = prevTotals.expenses > 0 ? (totals.expenses - prevTotals.expenses) / prevTotals.expenses : null;

  const attention: { label: string; tone: 'danger' | 'warning' | 'info' | 'neutral'; page: Parameters<typeof navigate>[0]; section?: string }[] = [];
  if (billsSummary.overdueCount > 0) {
    attention.push({
      label: `${billsSummary.overdueCount} bill${billsSummary.overdueCount === 1 ? '' : 's'} overdue · ${money(billsSummary.overdueAmount)}`,
      tone: 'danger',
      page: 'bills',
    });
  }
  if (billsSummary.dueTodayCount > 0) {
    attention.push({ label: `${billsSummary.dueTodayCount} bill${billsSummary.dueTodayCount === 1 ? '' : 's'} due today`, tone: 'warning', page: 'bills' });
  }
  if (budget.overCount > 0) {
    attention.push({ label: `${budget.overCount} budget categor${budget.overCount === 1 ? 'y' : 'ies'} over limit`, tone: 'warning', page: 'budget' });
  }
  if (emergency.target <= 0) {
    attention.push({ label: 'Set up your emergency fund', tone: 'info', page: 'emergency' });
  } else if (!emergency.funded) {
    attention.push({ label: `Emergency fund ${pct(emergency.progress)} funded`, tone: 'info', page: 'emergency' });
  }
  if (coverage.recommendedCover > 0 && coverage.additionalCover > 0) {
    attention.push({ label: `Life cover gap of ${compact(coverage.additionalCover)}`, tone: 'warning', page: 'insurance', section: 'coverage' });
  }

  const onMarkPaid = (id: string) => {
    const bill = state.bills.find((item) => item.id === id);
    update((current) => ({ ...current, bills: markBillPaidInList(current.bills, id, today) }));
    if (bill) {
      toast(
        bill.frequency === 'one-time'
          ? `Marked “${bill.name}” as paid.`
          : `“${bill.name}” marked paid — next due date scheduled.`,
        'success',
      );
    }
  };

  if (!hasAnything) {
    return (
      <div className="page dashboard">
        <PageHeader
          eyebrow={dateLine}
          title={`${greeting(now.getHours())}, ${displayName}`}
          description="Your workspace is ready. Start with a first record, or explore a complete example plan."
        />
        <Card className="getting-started">
          <div className="getting-started-head">
            <span className="getting-started-mark"><Sparkles size={22} aria-hidden="true" /></span>
            <div>
              <h2>Let’s plant your first numbers</h2>
              <p>Bloom works best with a little data. Pick whichever step feels easiest — you can add everything else later.</p>
            </div>
          </div>
          <div className="getting-started-grid">
            <button type="button" className="start-card" onClick={() => navigate('transactions', 'new')}>
              <span className="start-card-icon tone-primary"><Wallet size={20} aria-hidden="true" /></span>
              <strong>Record a transaction</strong>
              <span>Log your latest income or expense.</span>
              <span className="start-card-link">Add transaction <ArrowRight size={14} aria-hidden="true" /></span>
            </button>
            <button type="button" className="start-card" onClick={() => navigate('budget', 'new')}>
              <span className="start-card-icon tone-info"><PiggyBank size={20} aria-hidden="true" /></span>
              <strong>Set a monthly budget</strong>
              <span>Choose a limit for one spending category.</span>
              <span className="start-card-link">Create a budget <ArrowRight size={14} aria-hidden="true" /></span>
            </button>
            <button type="button" className="start-card" onClick={() => navigate('bills', 'new')}>
              <span className="start-card-icon tone-warning"><ReceiptText size={20} aria-hidden="true" /></span>
              <strong>Add a bill</strong>
              <span>Never miss a due date with reminders.</span>
              <span className="start-card-link">Add a bill <ArrowRight size={14} aria-hidden="true" /></span>
            </button>
            <button type="button" className="start-card" onClick={() => navigate('emergency')}>
              <span className="start-card-icon tone-success"><ShieldCheck size={20} aria-hidden="true" /></span>
              <strong>Plan your safety net</strong>
              <span>Estimate 3, 6 or 12 months of essentials.</span>
              <span className="start-card-link">Open emergency fund <ArrowRight size={14} aria-hidden="true" /></span>
            </button>
          </div>
          <div className="getting-started-demo">
            <div>
              <strong>Want to see everything working first?</strong>
              <span>Load a realistic sample household plan. Every sample record is tagged and removable in one click.</span>
            </div>
            <Button variant="primary" icon={<Sparkles size={16} />} onClick={loadSampleData}>
              Load sample plan
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="page dashboard">
      <PageHeader
        eyebrow={dateLine}
        title={`${greeting(now.getHours())}, ${displayName}`}
        description={
          totals.net >= 0
            ? `You’re ${money(totals.net)} ahead in ${monthLabel(month, locale)}. Keep it growing.`
            : `Spending is ${money(Math.abs(totals.net))} ahead of income in ${monthLabel(month, locale)}. A small adjustment goes a long way.`
        }
        actions={
          <>
            <Button variant="secondary" icon={<ReceiptText size={16} />} onClick={() => navigate('bills', 'new')}>
              Add bill
            </Button>
            <Button variant="primary" icon={<Plus size={17} />} onClick={() => navigate('transactions', 'new')}>
              Add transaction
            </Button>
          </>
        }
      />

      {attention.length > 0 && (
        <div className="attention-row" aria-label="Needs attention">
          {attention.slice(0, 4).map((item) => (
            <button
              key={item.label}
              type="button"
              className={cx('attention-pill', `attention-${item.tone}`)}
              onClick={() => navigate(item.page, item.section)}
            >
              <CircleAlert size={14} aria-hidden="true" />
              <span>{item.label}</span>
              <ArrowRight size={13} aria-hidden="true" />
            </button>
          ))}
        </div>
      )}

      <div className="stat-grid stat-grid-4">
        <StatCard
          label="Net worth"
          value={money(netWorth.netWorth)}
          tone={netWorth.netWorth >= 0 ? 'primary' : 'danger'}
          icon={<Wallet size={18} />}
          hint={
            <span>
              Assets {compact(netWorth.assets)} · Debts {compact(netWorth.liabilities)}
            </span>
          }
        />
        <StatCard
          label={`Income · ${shortMonthLabel(month, locale)}`}
          value={money(totals.income)}
          tone="success"
          icon={<ArrowUpRight size={18} />}
          hint={
            incomeDelta === null ? (
              'No income logged last month'
            ) : (
              <span className={incomeDelta >= 0 ? 'delta-up' : 'delta-down'}>
                {incomeDelta >= 0 ? <ArrowUpRight size={13} aria-hidden="true" /> : <ArrowDownRight size={13} aria-hidden="true" />}
                {pct(Math.abs(incomeDelta), 1)} vs last month
              </span>
            )
          }
        />
        <StatCard
          label={`Spending · ${shortMonthLabel(month, locale)}`}
          value={money(totals.expenses)}
          tone="warning"
          icon={<ArrowDownRight size={18} />}
          hint={
            budget.planned > 0 ? (
              <span>
                {pct(budgetPct)} of {money(budget.planned)} budgeted
              </span>
            ) : expenseDelta === null ? (
              'No budget set for this month'
            ) : (
              <span className={expenseDelta <= 0 ? 'delta-up' : 'delta-down'}>
                {expenseDelta <= 0 ? <ArrowDownRight size={13} aria-hidden="true" /> : <ArrowUpRight size={13} aria-hidden="true" />}
                {pct(Math.abs(expenseDelta), 1)} vs last month
              </span>
            )
          }
        />
        <StatCard
          label="Saved this month"
          value={money(totals.net)}
          tone={totals.net >= 0 ? 'info' : 'danger'}
          icon={<PiggyBank size={18} />}
          hint={
            totals.income > 0
              ? `${pct(totals.savingsRate)} savings rate`
              : 'Log income to see your savings rate'
          }
        />
      </div>

      <div className="dash-grid dash-grid-charts">
        <Card className="chart-card">
          <SectionTitle
            title="Cash flow"
            subtitle="Income and spending over the last six months"
            action={
              <button type="button" className="text-btn text-btn-strong" onClick={() => navigate('reports')}>
                Full report <ArrowRight size={13} aria-hidden="true" />
              </button>
            }
          />
          <GroupedBarChart
            ariaLabel="Income and spending for the last six months"
            data={cashflow.map((point) => ({
              label: shortMonthLabel(point.month, locale),
              fullLabel: monthLabel(point.month, locale),
              values: { income: point.income, expenses: point.expenses },
            }))}
            series={[
              { key: 'income', label: 'Income', color: 'var(--chart-1)' },
              { key: 'expenses', label: 'Spending', color: 'var(--chart-2)' },
            ]}
            formatValue={(value) => money(value)}
            formatAxis={compact}
            height={280}
            emptyMessage="Add a few transactions to see your cash flow."
          />
        </Card>

        <Card className="chart-card">
          <SectionTitle
            title="Where it went"
            subtitle={`Spending by category · ${monthLabel(month, locale)}`}
            action={
              <button type="button" className="text-btn text-btn-strong" onClick={() => navigate('transactions')}>
                View all <ArrowRight size={13} aria-hidden="true" />
              </button>
            }
          />
          <DonutChart
            segments={donutSegments}
            formatValue={money}
            centerLabel="Spent"
            ariaLabel="Spending by category this month"
            emptyMessage="No expenses logged this month yet."
            size={184}
          />
        </Card>
      </div>

      <div className="dash-grid dash-grid-3">
        <Card className="dash-list-card">
          <SectionTitle
            title="Upcoming bills"
            subtitle={
              billsSummary.unpaidCount > 0
                ? `${money(billsSummary.dueThisMonthAmount)} still due this month`
                : 'Everything is paid for now'
            }
            action={
              <button type="button" className="text-btn text-btn-strong" onClick={() => navigate('bills')}>
                All bills <ArrowRight size={13} aria-hidden="true" />
              </button>
            }
          />
          {upcomingBills.length === 0 ? (
            <EmptyState
              compact
              icon={<ReceiptText size={20} />}
              title="No unpaid bills"
              description="Add recurring bills to get gentle reminders before they’re due."
              action={
                <Button variant="secondary" size="sm" icon={<Plus size={15} />} onClick={() => navigate('bills', 'new')}>
                  Add bill
                </Button>
              }
            />
          ) : (
            <ul className="mini-bill-list">
              {upcomingBills.map((bill) => {
                const info = billDueInfo(bill, today);
                return (
                  <li key={bill.id} className="mini-bill">
                    <div className="mini-bill-main">
                      <span className="mini-bill-name">{bill.name}</span>
                      <span className="mini-bill-meta">
                        {bill.category} · {formatDate(bill.due, locale, { day: 'numeric', month: 'short' })}
                      </span>
                    </div>
                    <div className="mini-bill-side">
                      <strong>{money(bill.amount)}</strong>
                      <Badge tone={dueTone(info.tone)}>{info.label}</Badge>
                    </div>
                    <button
                      type="button"
                      className="pay-now-btn"
                      onClick={() => onMarkPaid(bill.id)}
                      aria-label={`Mark ${bill.name} as paid`}
                      title="Mark as paid"
                    >
                      <Check size={15} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card className="dash-list-card">
          <SectionTitle
            title="Savings goals"
            subtitle={
              state.goals.length > 0
                ? `${money(goalTotals.saved)} of ${money(goalTotals.target)} saved`
                : 'Turn plans into progress'
            }
            action={
              <button type="button" className="text-btn text-btn-strong" onClick={() => navigate('goals')}>
                All goals <ArrowRight size={13} aria-hidden="true" />
              </button>
            }
          />
          {goals.length === 0 ? (
            <EmptyState
              compact
              icon={<Target size={20} />}
              title="No goals yet"
              description="A goal could be a holiday, a new laptop or a fully-funded wedding."
              action={
                <Button variant="secondary" size="sm" icon={<Plus size={15} />} onClick={() => navigate('goals', 'new')}>
                  Add goal
                </Button>
              }
            />
          ) : (
            <ul className="mini-goal-list">
              {goals.slice(0, 3).map((goal) => {
                const progress = goalProgress(goal);
                return (
                  <li key={goal.id} className="mini-goal">
                    <div className="mini-goal-top">
                      <span className="mini-goal-name">
                        <Flag size={14} aria-hidden="true" /> {goal.name}
                      </span>
                      <strong>{pct(progress.progress)}</strong>
                    </div>
                    <ProgressBar
                      value={progress.progress}
                      tone={progress.complete ? 'success' : 'primary'}
                      label={`${goal.name} progress`}
                      size="sm"
                    />
                    <div className="mini-goal-meta">
                      <span>{money(goal.saved)} saved</span>
                      <span>{progress.complete ? 'Goal reached 🎉' : `${money(progress.remaining)} to go`}</span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card className="dash-list-card plan-health">
          <SectionTitle title="Plan health" subtitle="A quick check on your safety net and growth" />
          <div className="health-list">
            <button type="button" className="health-row" onClick={() => navigate('emergency')}>
              <span className="health-icon tone-success"><ShieldCheck size={18} aria-hidden="true" /></span>
              <span className="health-body">
                <span className="health-top">
                  <span className="health-name">Emergency fund</span>
                  <span className="health-value">
                    {emergency.target > 0 ? money(emergency.balance) : 'Not set up'}
                  </span>
                </span>
                {emergency.target > 0 ? (
                  <>
                    <ProgressBar
                      value={emergency.progress}
                      tone={emergency.funded ? 'success' : 'primary'}
                      label="Emergency fund progress"
                      size="sm"
                    />
                    <span className="health-meta">
                      {emergency.funded
                        ? `${state.emergency.targetMonths} months of essentials covered`
                        : `${pct(emergency.progress)} of ${money(emergency.target)}${
                            emergency.completionDate
                              ? ` · on track for ${formatDate(emergency.completionDate, locale, { month: 'short', year: 'numeric' })}`
                              : ''
                          }`}
                    </span>
                  </>
                ) : (
                  <span className="health-meta">Set your monthly essentials to get a target.</span>
                )}
              </span>
              <ArrowRight size={15} className="health-arrow" aria-hidden="true" />
            </button>

            <button type="button" className="health-row" onClick={() => navigate('sip')}>
              <span className="health-icon tone-info"><TrendingUp size={18} aria-hidden="true" /></span>
              <span className="health-body">
                <span className="health-top">
                  <span className="health-name">SIP plans</span>
                  <span className="health-value">{sipTotals.count > 0 ? money(sipTotals.maturity) : 'No plans yet'}</span>
                </span>
                <span className="health-meta">
                  {sipTotals.count > 0
                    ? `${sipTotals.count} plan${sipTotals.count === 1 ? '' : 's'} · ${money(sipTotals.invested)} invested · projected maturity`
                    : 'Estimate how monthly investing could grow.'}
                </span>
              </span>
              <ArrowRight size={15} className="health-arrow" aria-hidden="true" />
            </button>

            <button type="button" className="health-row" onClick={() => navigate('insurance', 'coverage')}>
              <span className="health-icon tone-accent"><HeartPulse size={18} aria-hidden="true" /></span>
              <span className="health-body">
                <span className="health-top">
                  <span className="health-name">Life cover</span>
                  <span className="health-value">{money(coverage.existingCover)}</span>
                </span>
                <span className="health-meta">
                  {coverage.recommendedCover <= 0
                    ? 'Use the coverage calculator to estimate your needs.'
                    : coverage.additionalCover > 0
                      ? `About ${money(coverage.additionalCover)} short of the ${money(coverage.recommendedCover)} estimate.`
                      : `Your active policies cover the ${money(coverage.recommendedCover)} estimate.`}
                </span>
              </span>
              <ArrowRight size={15} className="health-arrow" aria-hidden="true" />
            </button>

            <button type="button" className="health-row" onClick={() => navigate('calendar')}>
              <span className="health-icon tone-warning"><CalendarClock size={18} aria-hidden="true" /></span>
              <span className="health-body">
                <span className="health-top">
                  <span className="health-name">This month at a glance</span>
                  <span className="health-value">{budget.rows.length} budgets</span>
                </span>
                <span className="health-meta">
                  {budget.rows.length > 0
                    ? `${money(budget.remaining)} left across budgeted categories.`
                    : 'See bills, paydays and renewals on one calendar.'}
                </span>
              </span>
              <ArrowRight size={15} className="health-arrow" aria-hidden="true" />
            </button>
          </div>
        </Card>
      </div>
    </div>
  );
}
