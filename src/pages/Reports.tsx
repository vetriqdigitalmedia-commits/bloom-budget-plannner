import { useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Download,
  FileBarChart,
  FileSpreadsheet,
  Landmark,
  Percent,
  PiggyBank,
  Printer,
  ReceiptText,
  ShieldCheck,
  Target,
  TrendingDown,
  Wallet,
} from 'lucide-react';
import type { CsvCell } from '../lib/csv';
import {
  accountsCsv,
  billsCsv,
  budgetsCsv,
  debtsCsv,
  emergencyCsv,
  envelopesCsv,
  goalsCsv,
  paychecksCsv,
  policiesCsv,
  sipPlansCsv,
  transactionsCsv,
} from '../lib/csv';
import { csvErrorMessage, exportCsv } from '../lib/exports';
import {
  addMonthsToMonth,
  currentMonthKey,
  formatDate,
  lastNMonths,
  monthKeyOf,
  monthLabel,
  shortMonthLabel,
  todayISO,
} from '../lib/dates';
import {
  buildBudgetSummary,
  calculateCoverage,
  calculateEmergency,
  cashflowSeries,
  monthTotals,
  spendingByCategory,
  summarizeNetWorth,
  totalGoalSavings,
} from '../lib/calc';
import { useNavigate } from '../lib/routing';
import { useBloom } from '../store/BloomProvider';
import { useFormat } from '../components/useFormat';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  InfoNote,
  MonthNavigator,
  PageHeader,
  ProgressBar,
  SectionTitle,
  StatCard,
  cx,
} from '../components/ui';
import { CompositionBar, DonutChart, GroupedBarChart, chartColor, groupOther } from '../components/charts';

function spendingReportCsv(spending: ReturnType<typeof spendingByCategory>, previous: Map<string, number>): CsvCell[][] {
  const total = spending.reduce((sum, item) => sum + item.amount, 0);
  return [
    ['Category', 'Spent', 'Share of spending %', 'Previous month', 'Change %'],
    ...spending.map((item) => {
      const before = previous.get(item.category) ?? 0;
      const change = before > 0 ? (((item.amount - before) / before) * 100).toFixed(1) : '';
      return [item.category, item.amount.toFixed(2), (item.share * 100).toFixed(1), before.toFixed(2), change];
    }),
    ['Total', total.toFixed(2), '100.0', '', ''],
  ];
}

export function ReportsPage() {
  const { state, toast } = useBloom();
  const { money, compact, pct, settings } = useFormat();
  const navigate = useNavigate();
  const locale = state.settings.locale;
  const today = todayISO();
  const [month, setMonth] = useState(() => currentMonthKey(today));

  const prevMonth = addMonthsToMonth(month, -1);
  const monthTxs = useMemo(() => state.transactions.filter((item) => monthKeyOf(item.date) === month), [state.transactions, month]);
  const totals = useMemo(() => monthTotals(state.transactions, month), [state.transactions, month]);
  const prevTotals = useMemo(() => monthTotals(state.transactions, prevMonth), [state.transactions, prevMonth]);
  const cashflow = useMemo(() => cashflowSeries(state.transactions, lastNMonths(month, 6)), [state.transactions, month]);
  const spending = useMemo(() => spendingByCategory(state.transactions, month), [state.transactions, month]);
  const prevSpendingMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of spendingByCategory(state.transactions, prevMonth)) map.set(item.category, item.amount);
    return map;
  }, [state.transactions, prevMonth]);
  const donutSegments = useMemo(
    () =>
      groupOther(
        spending.map((item, index) => ({ label: item.category, value: item.amount, color: chartColor(index) })),
        6,
      ),
    [spending],
  );
  const budget = useMemo(() => buildBudgetSummary(state, month), [state, month]);
  const budgetRows = useMemo(
    () =>
      [...budget.rows].sort(
        (a, b) => Number(b.over) - Number(a.over) || b.progress - a.progress || b.spent - a.spent,
      ),
    [budget.rows],
  );
  const netWorth = useMemo(() => summarizeNetWorth(state.accounts), [state.accounts]);
  const assetParts = useMemo(() => {
    const map = new Map<string, number>();
    for (const account of state.accounts) {
      if (account.type !== 'Asset') continue;
      map.set(account.kind, (map.get(account.kind) ?? 0) + Math.max(0, account.balance));
    }
    return groupOther(
      [...map.entries()].map(([label, value], index) => ({ label, value, color: chartColor(index) })),
      5,
    );
  }, [state.accounts]);
  const accountRows = useMemo(
    () => [...state.accounts].sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance)).slice(0, 5),
    [state.accounts],
  );
  const largestExpenses = useMemo(
    () =>
      monthTxs
        .filter((item) => item.type === 'expense')
        .sort((a, b) => b.amount - a.amount || b.date.localeCompare(a.date))
        .slice(0, 6),
    [monthTxs],
  );

  const emergency = useMemo(
    () => calculateEmergency(state.emergency, state.emergencyTransactions, today),
    [state.emergency, state.emergencyTransactions, today],
  );
  const goalTotals = useMemo(() => {
    const target = state.goals.reduce((sum, goal) => sum + Math.max(0, goal.target), 0);
    const saved = totalGoalSavings(state.goals);
    return { target, saved, progress: target > 0 ? saved / target : 0 };
  }, [state.goals]);
  const totalDebt = useMemo(() => state.debts.reduce((sum, debt) => sum + Math.max(0, debt.balance), 0), [state.debts]);
  const coverage = useMemo(
    () => calculateCoverage(state.coverage, totalDebt, state.policies),
    [state.coverage, totalDebt, state.policies],
  );

  const incomeDelta = prevTotals.income > 0 ? (totals.income - prevTotals.income) / prevTotals.income : null;
  const expenseDelta = prevTotals.expenses > 0 ? (totals.expenses - prevTotals.expenses) / prevTotals.expenses : null;
  const netDelta = prevTotals.net !== 0 ? (totals.net - prevTotals.net) / Math.abs(prevTotals.net) : null;
  const ratePointDelta = prevTotals.income > 0 ? totals.savingsRate - prevTotals.savingsRate : null;

  const hasMonthData = monthTxs.length > 0 || budget.rows.length > 0;
  const maxCategory = spending[0]?.amount ?? 0;

  const exportNow = (name: string, rows: CsvCell[][], label: string) => {
    const ok = exportCsv(name, rows);
    toast(ok ? `${label} exported to CSV.` : csvErrorMessage(), ok ? 'success' : 'error');
  };

  const coreExports: { key: string; label: string; count: number; run: () => void }[] = [
    {
      key: 'transactions-month',
      label: `Spending report · ${shortMonthLabel(month, locale)}`,
      count: monthTxs.length,
      run: () =>
        exportNow(`spending-report-${month}`, spendingReportCsv(spending, prevSpendingMap), `${monthLabel(month, locale)} report`),
    },
    {
      key: 'transactions',
      label: 'All transactions',
      count: state.transactions.length,
      run: () => exportNow('transactions', transactionsCsv(state.transactions), 'Transactions'),
    },
    { key: 'budgets', label: 'Monthly budgets', count: state.budgets.length, run: () => exportNow('budgets', budgetsCsv(state), 'Budgets') },
    { key: 'envelopes', label: 'Cash envelopes', count: state.envelopes.length, run: () => exportNow('envelopes', envelopesCsv(state), 'Envelopes') },
    { key: 'paychecks', label: 'Income & paychecks', count: state.paychecks.length, run: () => exportNow('paychecks', paychecksCsv(state), 'Paychecks') },
    { key: 'bills', label: 'Bills & subscriptions', count: state.bills.length, run: () => exportNow('bills', billsCsv(state), 'Bills') },
    { key: 'goals', label: 'Savings goals', count: state.goals.length, run: () => exportNow('goals', goalsCsv(state), 'Goals') },
    { key: 'debts', label: 'Debts', count: state.debts.length, run: () => exportNow('debts', debtsCsv(state), 'Debts') },
    { key: 'accounts', label: 'Accounts & net worth', count: state.accounts.length, run: () => exportNow('accounts', accountsCsv(state), 'Accounts') },
    { key: 'sip', label: 'SIP plans', count: state.sipPlans.length, run: () => exportNow('sip-plans', sipPlansCsv(state, today), 'SIP plans') },
    { key: 'policies', label: 'Insurance policies', count: state.policies.length, run: () => exportNow('insurance-policies', policiesCsv(state), 'Insurance policies') },
    {
      key: 'emergency',
      label: 'Emergency fund entries',
      count: state.emergencyTransactions.length,
      run: () => exportNow('emergency-fund', emergencyCsv(state), 'Emergency fund entries'),
    },
  ];

  const printDate = formatDate(today, locale, { day: 'numeric', month: 'long', year: 'numeric' });

  return (
    <div className="page reports-page">
      <div className="report-print-head" aria-hidden="true">
        <div>
          <span className="report-print-brand">Bloom · Smart Budget Planner</span>
          {/* Print-only heading; kept as plain text so the page has one real <h1>. */}
          <div className="report-print-title">Reports &amp; Insights</div>
        </div>
        <div className="report-print-meta">
          <strong>{monthLabel(month, locale)}</strong>
          <span>
            {state.displayName.trim() ? `${state.displayName.trim()} · ` : ''}Generated {printDate}
          </span>
        </div>
      </div>

      <PageHeader
        eyebrow="Reports"
        title="Reports & Insights"
        description="Understand where your money went, how your budget held up and how your plans are growing."
        actions={
          <>
            <Button variant="secondary" icon={<Printer size={16} />} onClick={() => window.print()}>
              Print / Save PDF
            </Button>
            <Button
              variant="primary"
              icon={<Download size={16} />}
              onClick={() =>
                exportNow(`spending-report-${month}`, spendingReportCsv(spending, prevSpendingMap), `${monthLabel(month, locale)} report`)
              }
            >
              Export month CSV
            </Button>
          </>
        }
      />

      <Card className="toolbar-card no-print">
        <div className="toolbar report-toolbar">
          <MonthNavigator id="report-month" label="Report month" value={month} onChange={setMonth} />
          <div className="report-period">
            <span>Reporting period</span>
            <strong>{monthLabel(month, locale)}</strong>
          </div>
          <div className="report-toolbar-right">
            {month !== currentMonthKey(today) && (
              <Button variant="soft" size="sm" onClick={() => setMonth(currentMonthKey(today))}>
                Jump to this month
              </Button>
            )}
            <span className="report-compare-note">Compared with {monthLabel(prevMonth, locale)}</span>
          </div>
        </div>
      </Card>

      {!hasMonthData && (
        <InfoNote tone="info" title={`Nothing recorded for ${monthLabel(month, locale)} yet`}>
          Pick another month above, or add transactions and budgets to see this report fill in. The cash flow chart
          below still shows the six months ending in {shortMonthLabel(month, locale)}.
        </InfoNote>
      )}

      <div className="stat-grid stat-grid-4">
        <StatCard
          label="Income"
          value={money(totals.income)}
          tone="success"
          icon={<ArrowUpRight size={18} />}
          hint={
            incomeDelta === null ? (
              'No income logged the month before'
            ) : (
              <span className={incomeDelta >= 0 ? 'delta-up' : 'delta-down'}>
                {incomeDelta >= 0 ? <ArrowUpRight size={13} aria-hidden="true" /> : <ArrowDownRight size={13} aria-hidden="true" />}
                {pct(Math.abs(incomeDelta), 1)} vs previous month
              </span>
            )
          }
        />
        <StatCard
          label="Spending"
          value={money(totals.expenses)}
          tone="warning"
          icon={<ArrowDownRight size={18} />}
          hint={
            expenseDelta === null ? (
              'No spending logged the month before'
            ) : (
              <span className={expenseDelta <= 0 ? 'delta-up' : 'delta-down'}>
                {expenseDelta <= 0 ? <ArrowDownRight size={13} aria-hidden="true" /> : <ArrowUpRight size={13} aria-hidden="true" />}
                {pct(Math.abs(expenseDelta), 1)} vs previous month
              </span>
            )
          }
        />
        <StatCard
          label="Net saved"
          value={money(totals.net)}
          tone={totals.net >= 0 ? 'info' : 'danger'}
          icon={<PiggyBank size={18} />}
          hint={
            netDelta === null ? (
              'No net savings the month before'
            ) : (
              <span className={netDelta >= 0 ? 'delta-up' : 'delta-down'}>
                {netDelta >= 0 ? <ArrowUpRight size={13} aria-hidden="true" /> : <ArrowDownRight size={13} aria-hidden="true" />}
                {pct(Math.abs(netDelta), 1)} vs previous month
              </span>
            )
          }
        />
        <StatCard
          label="Savings rate"
          value={totals.income > 0 ? pct(totals.savingsRate) : '—'}
          tone={totals.income > 0 && totals.savingsRate >= 0.2 ? 'primary' : 'neutral'}
          icon={<Percent size={18} />}
          hint={
            totals.income <= 0
              ? 'Log income to see your savings rate'
              : ratePointDelta === null
                ? 'No income logged the month before'
                : `${ratePointDelta >= 0 ? '+' : '−'}${Math.abs(ratePointDelta * 100).toFixed(1)} pts vs previous month (${pct(prevTotals.savingsRate)})`
          }
        />
      </div>

      <div className="dash-grid dash-grid-charts">
        <Card className="chart-card">
          <SectionTitle
            title="Cash flow · last 6 months"
            subtitle={`Income and spending ending ${monthLabel(month, locale)}`}
          />
          <GroupedBarChart
            ariaLabel={`Income and spending for the six months ending ${monthLabel(month, locale)}`}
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
            emptyMessage="No transactions recorded in this six-month window yet."
          />
          <div className="report-summary-strip">
            <div>
              <span>6-month income</span>
              <strong>{money(cashflow.reduce((sum, point) => sum + point.income, 0))}</strong>
            </div>
            <div>
              <span>6-month spending</span>
              <strong>{money(cashflow.reduce((sum, point) => sum + point.expenses, 0))}</strong>
            </div>
            <div>
              <span>6-month net saved</span>
              <strong
                className={
                  cashflow.reduce((sum, point) => sum + point.savings, 0) >= 0 ? 'amount-in' : 'amount-out'
                }
              >
                {money(cashflow.reduce((sum, point) => sum + point.savings, 0))}
              </strong>
            </div>
          </div>
        </Card>

        <Card className="chart-card">
          <SectionTitle
            title="Spending by category"
            subtitle={`Share of ${money(totals.expenses)} spent in ${monthLabel(month, locale)}`}
          />
          <DonutChart
            segments={donutSegments}
            formatValue={money}
            centerLabel="Spent"
            ariaLabel={`Spending by category for ${monthLabel(month, locale)}`}
            emptyMessage="No expenses logged for this month yet."
            size={188}
          />
        </Card>
      </div>

      <div className="dash-grid dash-grid-2">
        <Card className="table-card report-card">
          <div className="table-card-head">
            <SectionTitle
              title="Category breakdown"
              subtitle={`Every expense category in ${monthLabel(month, locale)}, compared with ${shortMonthLabel(prevMonth, locale)}`}
            />
          </div>
          {spending.length === 0 ? (
            <EmptyState
              compact
              icon={<FileBarChart size={22} />}
              title="No spending to break down"
              description="Once you add expenses for this month, each category appears here with its share and month-on-month change."
              action={
                <Button variant="secondary" size="sm" icon={<ArrowRight size={14} />} onClick={() => navigate('transactions', 'new')}>
                  Add a transaction
                </Button>
              }
            />
          ) : (
            <div
              className="table-scroll"
              role="region"
              aria-label={`Spending by category for ${monthLabel(month, locale)}`}
              tabIndex={0}
            >
              <table className="data-table report-table">
                <caption className="sr-only">Spending by category for {monthLabel(month, locale)}</caption>
                <thead>
                  <tr>
                    <th scope="col">Category</th>
                    <th scope="col" className="num">Spent</th>
                    <th scope="col" className="num">Share</th>
                    <th scope="col" className="num">vs {shortMonthLabel(prevMonth, locale)}</th>
                    <th scope="col" className="progress-col">Share of spending</th>
                  </tr>
                </thead>
                <tbody>
                  {spending.map((item, index) => {
                    const before = prevSpendingMap.get(item.category) ?? 0;
                    const change = before > 0 ? (item.amount - before) / before : null;
                    return (
                      <tr key={item.category}>
                        <td data-label="Category">
                          <span className="report-cat">
                            <span className="legend-dot" style={{ background: chartColor(index) }} aria-hidden="true" />
                            {item.category}
                          </span>
                        </td>
                        <td className="num" data-label="Spent"><strong>{money(item.amount)}</strong></td>
                        <td className="num" data-label="Share">{pct(item.share)}</td>
                        <td className="num" data-label="Change">
                          {before === 0 ? (
                            <span className="delta-flat">New</span>
                          ) : change === null ? (
                            <span className="delta-flat">—</span>
                          ) : (
                            <span className={change > 0 ? 'delta-down' : change < 0 ? 'delta-up' : 'delta-flat'}>
                              {change > 0 ? '+' : change < 0 ? '−' : ''}
                              {pct(Math.abs(change), 0)}
                            </span>
                          )}
                        </td>
                        <td className="progress-col" data-label="Share of spending">
                          <ProgressBar
                            value={item.share}
                            tone={item.share >= 0.35 ? 'warning' : 'primary'}
                            label={`${item.category} share of spending`}
                            size="sm"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr>
                    <td>Total spending</td>
                    <td className="num">{money(totals.expenses)}</td>
                    <td className="num">100%</td>
                    <td className="num">
                      {prevTotals.expenses > 0 ? (
                        <span className={totals.expenses <= prevTotals.expenses ? 'delta-up' : 'delta-down'}>
                          {pct(Math.abs((totals.expenses - prevTotals.expenses) / prevTotals.expenses), 0)}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="progress-col">
                      <span className="table-count">
                        {spending.length} categor{spending.length === 1 ? 'y' : 'ies'}
                        {maxCategory > 0 ? ` · top: ${spending[0].category}` : ''}
                      </span>
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </Card>

        <Card className="report-card budget-report">
          <SectionTitle
            title="Budget performance"
            subtitle={`How spending compared with your limits in ${monthLabel(month, locale)}`}
            action={
              <Badge tone={budget.overCount > 0 ? 'danger' : budget.rows.length > 0 ? 'success' : 'neutral'}>
                {budget.rows.length === 0
                  ? 'No budgets'
                  : budget.overCount > 0
                    ? `${budget.overCount} over limit`
                    : 'All within limit'}
              </Badge>
            }
          />
          {budget.rows.length === 0 ? (
            <EmptyState
              compact
              icon={<Wallet size={22} />}
              title="No budgets set for this month"
              description="Give your categories a monthly limit to see planned versus actual spending here."
              action={
                <Button variant="secondary" size="sm" icon={<ArrowRight size={14} />} onClick={() => navigate('budget')}>
                  Set budgets
                </Button>
              }
            />
          ) : (
            <>
              <div className="report-budget-stats">
                <div className="mini-stat mini-stat-primary">
                  <span className="mini-stat-label">Planned</span>
                  <strong>{money(budget.planned)}</strong>
                  <span className="mini-stat-hint">{budget.rows.length} categories</span>
                </div>
                <div className="mini-stat mini-stat-info">
                  <span className="mini-stat-label">Spent in budget</span>
                  <strong>{money(budget.spentInBudgeted)}</strong>
                  <span className="mini-stat-hint">{budget.planned > 0 ? pct(budget.spentInBudgeted / budget.planned) : '0%'} of plan</span>
                </div>
                <div className={cx('mini-stat', budget.remaining < 0 ? 'mini-stat-danger' : 'mini-stat-success')}>
                  <span className="mini-stat-label">{budget.remaining < 0 ? 'Over plan by' : 'Left to spend'}</span>
                  <strong>{money(Math.abs(budget.remaining))}</strong>
                  <span className="mini-stat-hint">{budget.unbudgetedSpent > 0 ? `${money(budget.unbudgetedSpent)} in unbudgeted categories` : 'All spending is budgeted'}</span>
                </div>
              </div>

              <ul className="report-budget-list">
                {budgetRows.map((row) => {
                  const tone = row.over ? 'danger' : row.progress >= 0.85 ? 'warning' : 'primary';
                  return (
                    <li key={row.budget.id}>
                      <div className="report-budget-row">
                        <span className="report-budget-name">{row.budget.category}</span>
                        <span className="report-budget-values">
                          {money(row.spent)} <span>of {money(row.budget.limit)}</span>
                        </span>
                        <Badge tone={row.over ? 'danger' : row.progress >= 0.85 ? 'warning' : 'neutral'}>
                          {row.over ? `${money(Math.abs(row.remaining))} over` : `${money(row.remaining)} left`}
                        </Badge>
                      </div>
                      <ProgressBar
                        value={row.progress}
                        tone={tone}
                        label={`${row.budget.category} budget used`}
                        size="sm"
                      />
                    </li>
                  );
                })}
              </ul>

              {budget.unbudgetedSpent > 0 && (
                <p className="report-note">
                  <ReceiptText size={14} aria-hidden="true" /> {money(budget.unbudgetedSpent)} of spending sits in categories
                  without a budget this month — total spending was {money(budget.totalSpent)}.
                </p>
              )}
            </>
          )}
        </Card>
      </div>

      <div className="dash-grid dash-grid-2">
        <Card className="report-card">
          <SectionTitle
            title="Largest expenses"
            subtitle={`Biggest outflows in ${monthLabel(month, locale)}`}
            action={
              <button type="button" className="text-btn text-btn-strong" onClick={() => navigate('transactions')}>
                All transactions <ArrowRight size={13} aria-hidden="true" />
              </button>
            }
          />
          {largestExpenses.length === 0 ? (
            <EmptyState
              compact
              icon={<ReceiptText size={22} />}
              title="No expenses this month"
              description="Log your spending and Bloom will surface the largest items here."
            />
          ) : (
            <ol className="rank-list">
              {largestExpenses.map((item, index) => (
                <li key={item.id} className="rank-item">
                  <span className="rank-num" aria-hidden="true">{index + 1}</span>
                  <span className="rank-body">
                    <strong>{item.title}</strong>
                    <span>
                      {item.category} · {formatDate(item.date, locale, { day: 'numeric', month: 'short' })}
                    </span>
                  </span>
                  <span className="rank-value">
                    −{money(item.amount)}
                    {totals.expenses > 0 && (
                      <small>{pct(item.amount / totals.expenses)} of spending</small>
                    )}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </Card>

        <Card className="report-card networth-report">
          <SectionTitle
            title="Net worth snapshot"
            subtitle="What you own minus what you owe, from Accounts & Net Worth"
            action={
              <button type="button" className="text-btn text-btn-strong" onClick={() => navigate('accounts')}>
                Manage accounts <ArrowRight size={13} aria-hidden="true" />
              </button>
            }
          />
          {state.accounts.length === 0 ? (
            <EmptyState
              compact
              icon={<Landmark size={22} />}
              title="No accounts added yet"
              description="Add savings, investments and loans to see your net worth here."
              action={
                <Button variant="secondary" size="sm" icon={<ArrowRight size={14} />} onClick={() => navigate('accounts')}>
                  Add an account
                </Button>
              }
            />
          ) : (
            <>
              <div className="report-networth-hero">
                <div>
                  <span>Net worth</span>
                  <strong className={netWorth.netWorth >= 0 ? '' : 'amount-out'}>{money(netWorth.netWorth)}</strong>
                </div>
                <div className="report-networth-split">
                  <div>
                    <span>Assets</span>
                    <strong>{money(netWorth.assets)}</strong>
                  </div>
                  <div>
                    <span>Liabilities</span>
                    <strong>{money(netWorth.liabilities)}</strong>
                  </div>
                </div>
              </div>
              <div className="report-asset-mix">
                <h3>Asset mix</h3>
                {assetParts.length > 0 ? (
                  <CompositionBar
                    parts={assetParts.map((part, index) => ({ ...part, color: part.color ?? chartColor(index) }))}
                    formatValue={money}
                    ariaLabel="Asset composition by account kind"
                  />
                ) : (
                  <p className="report-note">No asset accounts recorded yet.</p>
                )}
              </div>
              <ul className="report-account-list">
                {accountRows.map((account) => (
                  <li key={account.id}>
                    <span className="report-account-name">
                      <strong>{account.name}</strong>
                      <small>{account.kind}</small>
                    </span>
                    <Badge tone={account.type === 'Liability' ? 'warning' : 'success'}>{account.type}</Badge>
                    <span className={cx('report-account-balance', account.type === 'Liability' && 'amount-out')}>
                      {account.type === 'Liability' ? '−' : ''}
                      {money(account.balance)}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
      </div>

      <Card className="dash-list-card report-plans">
        <SectionTitle title="Plan snapshot" subtitle="A quick read on your safety net, goals, debt and cover" />
        <div className="health-list health-list-2">
          <button type="button" className="health-row" onClick={() => navigate('emergency')}>
            <span className="health-icon tone-success"><ShieldCheck size={18} aria-hidden="true" /></span>
            <span className="health-body">
              <span className="health-top">
                <span className="health-name">Emergency fund</span>
                <span className="health-value">{emergency.target > 0 ? money(emergency.balance) : 'Not set up'}</span>
              </span>
              {emergency.target > 0 ? (
                <>
                  <ProgressBar value={emergency.progress} tone={emergency.funded ? 'success' : 'primary'} label="Emergency fund progress" size="sm" />
                  <span className="health-meta">
                    {emergency.funded
                      ? `${state.emergency.targetMonths} months of essentials covered`
                      : `${pct(emergency.progress)} of ${money(emergency.target)} · ${money(emergency.remaining)} to go`}
                  </span>
                </>
              ) : (
                <span className="health-meta">Set monthly essentials to get a target.</span>
              )}
            </span>
            <ArrowRight size={15} className="health-arrow" aria-hidden="true" />
          </button>

          <button type="button" className="health-row" onClick={() => navigate('goals')}>
            <span className="health-icon tone-info"><Target size={18} aria-hidden="true" /></span>
            <span className="health-body">
              <span className="health-top">
                <span className="health-name">Savings goals</span>
                <span className="health-value">{state.goals.length > 0 ? pct(goalTotals.progress) : 'No goals yet'}</span>
              </span>
              {state.goals.length > 0 && (
                <ProgressBar value={goalTotals.progress} tone="primary" label="Savings goals progress" size="sm" />
              )}
              <span className="health-meta">
                {state.goals.length > 0
                  ? `${money(goalTotals.saved)} saved of ${money(goalTotals.target)} across ${state.goals.length} goal${state.goals.length === 1 ? '' : 's'}`
                  : 'Turn plans into progress with a savings goal.'}
              </span>
            </span>
            <ArrowRight size={15} className="health-arrow" aria-hidden="true" />
          </button>

          <button type="button" className="health-row" onClick={() => navigate('debt')}>
            <span className="health-icon tone-danger"><TrendingDown size={18} aria-hidden="true" /></span>
            <span className="health-body">
              <span className="health-top">
                <span className="health-name">Debt payoff</span>
                <span className="health-value">{totalDebt > 0 ? money(totalDebt) : 'No debts tracked'}</span>
              </span>
              <span className="health-meta">
                {totalDebt > 0
                  ? `${state.debts.length} debt${state.debts.length === 1 ? '' : 's'} · strategy: ${state.settings.debtStrategy === 'avalanche' ? 'avalanche (highest APR first)' : 'snowball (smallest balance first)'}`
                  : 'Add loans or credit cards to compare snowball and avalanche.'}
              </span>
            </span>
            <ArrowRight size={15} className="health-arrow" aria-hidden="true" />
          </button>

          <button type="button" className="health-row" onClick={() => navigate('insurance', 'coverage')}>
            <span className="health-icon tone-accent"><ShieldCheck size={18} aria-hidden="true" /></span>
            <span className="health-body">
              <span className="health-top">
                <span className="health-name">Life cover</span>
                <span className="health-value">{money(coverage.existingCover)}</span>
              </span>
              <span className="health-meta">
                {coverage.recommendedCover <= 0
                  ? 'Use the coverage calculator to estimate your needs.'
                  : coverage.additionalCover > 0
                    ? `${money(coverage.additionalCover)} short of the ${money(coverage.recommendedCover)} estimate.`
                    : `Covers the ${money(coverage.recommendedCover)} estimate.`}
              </span>
            </span>
            <ArrowRight size={15} className="health-arrow" aria-hidden="true" />
          </button>
        </div>
      </Card>

      <Card className="report-card export-center no-print">
        <SectionTitle
          title="Export centre"
          subtitle="Download any dataset as a CSV spreadsheet. Backups remain available in Settings → Backup & data."
          action={<Badge tone="neutral"><FileSpreadsheet size={13} aria-hidden="true" /> {coreExports.length} exports</Badge>}
        />
        <div className="export-grid">
          {coreExports.map((item) => (
            <button
              key={item.key}
              type="button"
              className="export-item"
              disabled={item.count === 0}
              onClick={item.run}
            >
              <span className="export-icon" aria-hidden="true"><Download size={16} /></span>
              <span className="export-text">
                <strong>{item.label}</strong>
                <small>{item.count === 0 ? 'No records yet' : `${item.count} record${item.count === 1 ? '' : 's'}`}</small>
              </span>
            </button>
          ))}
        </div>
        <p className="export-hint">
          Tip: “Print / Save PDF” opens your browser’s print dialog. Choose “Save as PDF” as the destination to keep a
          polished copy of this report.
        </p>
      </Card>
    </div>
  );
}
