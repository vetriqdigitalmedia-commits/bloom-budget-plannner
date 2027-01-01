import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowDownRight,
  CheckCircle2,
  Download,
  Pencil,
  Plus,
  Search,
  Snowflake,
  Trash2,
  TrendingDown,
  Zap,
} from 'lucide-react';
import type { Debt, DebtStrategy } from '../types';
import { useBloom } from '../store/BloomProvider';
import { useFormat } from '../components/useFormat';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  FormGrid,
  IconButton,
  InfoNote,
  Input,
  Modal,
  PageHeader,
  SectionTitle,
  SegmentedControl,
} from '../components/ui';
import { LineAreaChart } from '../components/charts';
import { simulateDebtPayoff, sortDebtsForStrategy, type PayoffResult } from '../lib/calc';
import { clamp, uid } from '../lib/format';
import { LIMITS } from '../lib/constants';
import { debtsCsv } from '../lib/csv';
import { csvErrorMessage, exportCsv } from '../lib/exports';

const EXTRA_KEY = 'bloom-debt-extra-v1';

interface DebtForm {
  name: string;
  balance: string;
  apr: string;
  minimum: string;
}

const emptyForm = (): DebtForm => ({ name: '', balance: '', apr: '', minimum: '' });

function monthsLabel(months: number): string {
  if (months <= 0) return 'No payments needed';
  const years = Math.floor(months / 12);
  const rest = months % 12;
  if (years === 0) return `${months} month${months === 1 ? '' : 's'}`;
  if (rest === 0) return `${years} year${years === 1 ? '' : 's'}`;
  return `${years} yr ${rest} mo`;
}

function shortMonthLabel(month: number): string {
  if (month === 0) return 'Now';
  if (month < 12) return `${month}m`;
  const years = Math.floor(month / 12);
  const rest = month % 12;
  return rest === 0 ? `${years}y` : `${years}y ${rest}m`;
}

interface SeriesResult {
  labels: string[];
  values: number[];
  clearMonth: Record<string, number>;
  feasible: boolean;
}

/** Same amortisation logic as simulateDebtPayoff, capturing the balance curve and clearance months. */
function simulateSeries(debts: Debt[], extraMonthly: number, strategy: DebtStrategy): SeriesResult {
  const active = debts
    .filter((debt) => debt.balance > 0.005)
    .map((debt) => ({ id: debt.id, name: debt.name, balance: Math.max(0, debt.balance), apr: Math.max(0, debt.apr), minimum: Math.max(0, debt.minimum) }));
  const ordered = sortDebtsForStrategy(active, strategy) as typeof active;
  const monthlyBudget = ordered.reduce((sum, debt) => sum + debt.minimum, 0) + Math.max(0, extraMonthly);
  const clearMonth: Record<string, number> = {};
  const total = ordered.reduce((sum, debt) => sum + debt.balance, 0);
  const all: { month: number; balance: number }[] = [{ month: 0, balance: total }];
  if (ordered.length === 0) return { labels: ['Now'], values: [0], clearMonth, feasible: true };
  if (monthlyBudget <= 0) return { labels: ['Now'], values: [total], clearMonth, feasible: false };
  let feasible = true;
  for (let month = 1; month <= 600; month += 1) {
    const open = ordered.filter((debt) => debt.balance > 0.005);
    if (open.length === 0) break;
    const before = open.reduce((sum, debt) => sum + debt.balance, 0);
    for (const debt of open) debt.balance += debt.balance * (debt.apr / 100 / 12);
    let paid = 0;
    for (const debt of ordered) {
      if (debt.balance <= 0) continue;
      const min = Math.min(debt.balance, debt.minimum);
      debt.balance -= min;
      paid += min;
    }
    let leftover = Math.max(0, monthlyBudget - paid);
    for (const debt of ordered) {
      if (leftover <= 0) break;
      if (debt.balance <= 0) continue;
      const payment = Math.min(debt.balance, leftover);
      debt.balance -= payment;
      leftover -= payment;
      paid += payment;
    }
    const after = ordered.reduce((sum, debt) => sum + Math.max(0, debt.balance), 0);
    all.push({ month, balance: after });
    for (const debt of ordered) {
      if (debt.balance <= 0.01 && clearMonth[debt.id] === undefined) clearMonth[debt.id] = month;
    }
    if (after <= 0.01) break;
    if (after >= before - 0.005) {
      feasible = false;
      break;
    }
  }
  // Sample down to at most 25 points so the chart stays readable.
  const maxPoints = 25;
  const step = Math.max(1, Math.ceil((all.length - 1) / (maxPoints - 1)));
  const sampled = all.filter((_, index) => index === 0 || index === all.length - 1 || index % step === 0);
  return {
    labels: sampled.map((point) => shortMonthLabel(point.month)),
    values: sampled.map((point) => point.balance),
    clearMonth,
    feasible,
  };
}

export function DebtPage() {
  const { state, update, toast, confirm } = useBloom();
  const { money, compact } = useFormat();
  const strategy = state.settings.debtStrategy;

  const [search, setSearch] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<DebtForm>(emptyForm);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [extra, setExtra] = useState(() => {
    try {
      const raw = localStorage.getItem(EXTRA_KEY);
      const parsed = raw ? Number(raw) : 0;
      return Number.isFinite(parsed) && parsed > 0 ? String(parsed) : '';
    } catch {
      return '';
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(EXTRA_KEY, String(Number(extra) || 0));
    } catch {
      // Preference caching only.
    }
  }, [extra]);

  const extraAmount = useMemo(() => {
    const value = Number(extra);
    return Number.isFinite(value) && value > 0 ? value : 0;
  }, [extra]);

  const totals = useMemo(() => {
    let balance = 0;
    let minimum = 0;
    let interest = 0;
    for (const debt of state.debts) {
      balance += Math.max(0, debt.balance);
      minimum += Math.max(0, debt.minimum);
      interest += Math.max(0, debt.balance) * (Math.max(0, debt.apr) / 100 / 12);
    }
    return {
      balance,
      minimum,
      interest,
      avgApr: balance > 0 ? state.debts.reduce((sum, debt) => sum + Math.max(0, debt.balance) * Math.max(0, debt.apr), 0) / balance : 0,
    };
  }, [state.debts]);

  const snowball = useMemo(() => simulateDebtPayoff(state.debts, extraAmount, 'snowball'), [state.debts, extraAmount]);
  const avalanche = useMemo(() => simulateDebtPayoff(state.debts, extraAmount, 'avalanche'), [state.debts, extraAmount]);
  const selected = strategy === 'avalanche' ? avalanche : snowball;
  const series = useMemo(() => simulateSeries(state.debts, extraAmount, strategy), [state.debts, extraAmount, strategy]);

  const orderedDebts = useMemo(() => {
    const byId = new Map(state.debts.map((debt) => [debt.id, debt]));
    return selected.order.map((id) => byId.get(id)).filter((debt): debt is Debt => Boolean(debt));
  }, [selected.order, state.debts]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return sortDebtsForStrategy(state.debts, strategy).filter((debt) => !query || debt.name.toLowerCase().includes(query));
  }, [state.debts, strategy, search]);

  const openCreate = () => {
    setEditingId(null);
    setForm(emptyForm());
    setErrors({});
    setFormOpen(true);
  };

  const openEdit = (debt: Debt) => {
    setEditingId(debt.id);
    setForm({ name: debt.name, balance: String(debt.balance), apr: String(debt.apr), minimum: String(debt.minimum) });
    setErrors({});
    setFormOpen(true);
  };

  const closeForm = () => {
    setFormOpen(false);
    setEditingId(null);
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    const name = form.name.trim();
    const balance = Number(form.balance);
    const apr = form.apr.trim() === '' ? 0 : Number(form.apr);
    const minimum = form.minimum.trim() === '' ? 0 : Number(form.minimum);
    if (!name) next.name = 'Give this debt a name, e.g. Credit card or Car loan.';
    if (!form.balance.trim() || !Number.isFinite(balance) || balance <= 0) next.balance = 'Enter the outstanding balance above zero.';
    if (!Number.isFinite(apr) || apr < 0 || apr > 100) next.apr = 'Enter an annual interest rate between 0 and 100%.';
    if (!Number.isFinite(minimum) || minimum < 0) next.minimum = 'Enter zero or the minimum monthly payment.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    const cleanBalance = Math.round(clamp(balance, 0.01, LIMITS.amountMax) * 100) / 100;
    const cleanApr = Math.round(apr * 100) / 100;
    const cleanMinimum = Math.round(clamp(minimum, 0, LIMITS.amountMax) * 100) / 100;
    if (editingId) {
      update((current) => ({
        ...current,
        debts: current.debts.map((debt) =>
          debt.id === editingId
            ? { ...debt, name, balance: cleanBalance, apr: cleanApr, minimum: cleanMinimum, isDemo: false }
            : debt,
        ),
      }));
      toast('Debt updated.');
    } else {
      const record: Debt = { id: uid('debt'), name, balance: cleanBalance, apr: cleanApr, minimum: cleanMinimum };
      update((current) => ({ ...current, debts: [...current.debts, record] }));
      toast(`“${name}” added to your payoff plan.`);
    }
    closeForm();
  };

  const onDelete = async (debt: Debt) => {
    const ok = await confirm({
      title: 'Delete this debt?',
      message: (
        <>
          <strong>{debt.name}</strong> ({money(debt.balance)} at {debt.apr}% APR) will be removed from your payoff plan.
        </>
      ),
      confirmLabel: 'Delete debt',
      tone: 'danger',
    });
    if (!ok) return;
    update((current) => ({ ...current, debts: current.debts.filter((item) => item.id !== debt.id) }));
    toast('Debt deleted.', 'info');
  };

  const setStrategy = (next: DebtStrategy) => {
    update((current) => ({ ...current, settings: { ...current.settings, debtStrategy: next } }));
    toast(next === 'avalanche' ? 'Using avalanche: highest APR first.' : 'Using snowball: smallest balance first.', 'info');
  };

  const onExport = () => {
    if (state.debts.length === 0) {
      toast('No debts to export yet.', 'info');
      return;
    }
    const ok = exportCsv('debts', debtsCsv({ ...state, debts: filtered.length > 0 ? filtered : state.debts }));
    toast(ok ? 'Debts exported to CSV.' : csvErrorMessage(), ok ? 'success' : 'error');
  };

  const renderPlanSummary = (result: PayoffResult, key: DebtStrategy, title: string, subtitle: string, icon: React.ReactNode) => {
    const active = strategy === key;
    return (
      <Card className={`strategy-card ${active ? 'is-active' : ''}`}>
        <div className="strategy-head">
          <span className={`strategy-icon ${key}`} aria-hidden="true">{icon}</span>
          <div>
            <h3>{title}</h3>
            <p>{subtitle}</p>
          </div>
          {active && <Badge tone="success" dot>Your plan</Badge>}
        </div>
        {result.feasible ? (
          <>
            <div className="strategy-stats">
              <div>
                <span>Time to debt-free</span>
                <strong>{monthsLabel(result.months)}</strong>
              </div>
              <div>
                <span>Total interest</span>
                <strong>{money(result.totalInterest)}</strong>
              </div>
              <div>
                <span>Total paid</span>
                <strong>{money(result.totalPaid)}</strong>
              </div>
            </div>
            {!active && (
              <Button variant="soft" size="sm" fullWidth onClick={() => setStrategy(key)}>
                Use {title.toLowerCase()}
              </Button>
            )}
          </>
        ) : (
          <p className="strategy-error">{result.reason ?? 'This plan does not pay off the debt.'}</p>
        )}
      </Card>
    );
  };

  return (
    <div className="page">
      <PageHeader
        title="Debt Payoff"
        description="Compare snowball and avalanche, then follow your plan."
        actions={
          <>
            <Button variant="secondary" icon={<Download size={16} />} onClick={onExport}>
              Export CSV
            </Button>
            <Button variant="primary" icon={<Plus size={17} />} onClick={openCreate}>
              Add debt
            </Button>
          </>
        }
      />

      <div className="stat-grid stat-grid-4">
        <div className="mini-stat mini-stat-danger">
          <span className="mini-stat-label"><TrendingDown size={15} aria-hidden="true" /> Total debt</span>
          <strong>{money(totals.balance)}</strong>
          <span className="mini-stat-hint">{state.debts.length} debt{state.debts.length === 1 ? '' : 's'} tracked</span>
        </div>
        <div className="mini-stat mini-stat-primary">
          <span className="mini-stat-label">Monthly minimums</span>
          <strong>{money(totals.minimum)}</strong>
          <span className="mini-stat-hint">Plus {money(extraAmount)} extra = {money(totals.minimum + extraAmount)}/mo</span>
        </div>
        <div className="mini-stat mini-stat-warning">
          <span className="mini-stat-label">Weighted average APR</span>
          <strong>{totals.avgApr.toFixed(1)}%</strong>
          <span className="mini-stat-hint">Weighted by balance</span>
        </div>
        <div className="mini-stat mini-stat-info">
          <span className="mini-stat-label">Interest this month</span>
          <strong>{money(totals.interest)}</strong>
          <span className="mini-stat-hint">Estimated at current balances</span>
        </div>
      </div>

      <Card className="debt-controls-card">
        <div className="debt-controls">
          <div>
            <h3>Your strategy</h3>
            <p>Pick the approach you’ll stick with. You can change it anytime.</p>
            <SegmentedControl<DebtStrategy>
              ariaLabel="Debt payoff strategy"
              value={strategy}
              onChange={setStrategy}
              options={[
                { value: 'snowball', label: 'Snowball', icon: <Snowflake size={15} /> },
                { value: 'avalanche', label: 'Avalanche', icon: <Zap size={15} /> },
              ]}
            />
          </div>
          <div className="debt-extra">
            <Field
              label="Extra monthly payment"
              htmlFor="debt-extra"
              hint="Beyond the minimums, paid toward your priority debt each month."
            >
              <Input
                id="debt-extra"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                placeholder="e.g. 5000"
                value={extra}
                onChange={(event) => setExtra(event.target.value)}
              />
            </Field>
          </div>
        </div>
      </Card>

      {state.debts.length === 0 ? (
        <Card>
          <EmptyState
            icon={<TrendingDown size={24} />}
            title="No debts added yet"
            description="Add credit cards, personal loans, car loans or education loans with their balance, APR and minimum payment. Bloom compares snowball and avalanche side by side."
            action={
              <Button variant="primary" icon={<Plus size={16} />} onClick={openCreate}>
                Add your first debt
              </Button>
            }
          />
        </Card>
      ) : (
        <>
          <div className="dash-grid dash-grid-2">
            {renderPlanSummary(
              snowball,
              'snowball',
              'Snowball',
              'Smallest balance first — quick wins build momentum.',
              <Snowflake size={19} />,
            )}
            {renderPlanSummary(
              avalanche,
              'avalanche',
              'Avalanche',
              'Highest interest rate first — mathematically cheapest.',
              <Zap size={19} />,
            )}
          </div>

          {snowball.feasible && avalanche.feasible && (
            <InfoNote tone={strategy === 'avalanche' ? 'success' : 'info'} title="How the two compare">
              {snowball.months === avalanche.months && Math.abs(snowball.totalInterest - avalanche.totalInterest) < 1 ? (
                <>With these debts and payments, snowball and avalanche finish at the same time with the same interest.</>
              ) : (() => {
                const monthsDiff = snowball.months - avalanche.months;
                const interestDiff = snowball.totalInterest - avalanche.totalInterest;
                const faster = monthsDiff > 0 ? 'Avalanche' : monthsDiff < 0 ? 'Snowball' : 'Neither';
                return (
                  <>
                    <strong>Avalanche</strong> costs {money(Math.abs(interestDiff))} {interestDiff <= 0 ? 'less' : 'more'} in interest
                    {monthsDiff !== 0 ? <> and finishes {monthsLabel(Math.abs(monthsDiff))} {faster === 'Neither' ? '' : faster === 'Avalanche' ? 'sooner' : 'later'}</> : null}
                    . Snowball can feel easier to stick with — consistency matters most.
                  </>
                );
              })()}
            </InfoNote>
          )}

          {!selected.feasible && (
            <InfoNote tone="warning" title="This plan doesn’t clear the balance">
              {selected.reason} Minimum payments may not cover interest, or the extra payment is too small. Try increasing the
              extra monthly payment.
            </InfoNote>
          )}

          <div className="dash-grid dash-grid-debt">
            <Card className="chart-card">
              <SectionTitle
                title={`${strategy === 'avalanche' ? 'Avalanche' : 'Snowball'} balance projection`}
                subtitle={
                  selected.feasible
                    ? `Balance falls from ${money(totals.balance)} to zero in ${monthsLabel(selected.months)}.`
                    : 'Projection paused while payments don’t reduce the balance.'
                }
              />
              <LineAreaChart
                ariaLabel={`Projected total debt balance using the ${strategy} strategy`}
                labels={series.labels}
                series={[{ name: 'Total balance', color: 'var(--chart-2)', values: series.values, fill: true }]}
                formatValue={(value) => money(value)}
                formatAxis={compact}
                height={260}
              />
            </Card>

            <Card className="payoff-order-card">
              <SectionTitle
                title="Payoff order"
                subtitle="Where each month’s extra payment goes, after minimums."
              />
              {orderedDebts.length === 0 ? (
                <EmptyState compact icon={<CheckCircle2 size={22} />} title="Nothing to pay off" description="No active debts with a balance." />
              ) : (
                <ol className="payoff-order">
                  {orderedDebts.map((debt, index) => (
                    <li key={debt.id}>
                      <span className="payoff-rank">{index + 1}</span>
                      <div className="payoff-info">
                        <strong>{debt.name}</strong>
                        <span>
                          {money(debt.balance)} · {debt.apr}% APR · min {money(debt.minimum)}
                        </span>
                      </div>
                      <Badge tone={index === 0 ? 'primary' : 'neutral'}>
                        {selected.feasible && series.clearMonth[debt.id] !== undefined
                          ? `Cleared by ${shortMonthLabel(series.clearMonth[debt.id])}`
                          : index === 0
                            ? 'Focus first'
                            : 'Next'}
                      </Badge>
                    </li>
                  ))}
                </ol>
              )}
              <p className="payoff-note">
                <ArrowDownRight size={14} aria-hidden="true" /> When a debt is cleared, its minimum payment rolls into the next
                one — so your total monthly outlay never drops.
              </p>
            </Card>
          </div>

          <Card className="table-card">
            <div className="table-toolbar">
              <div className="input-with-icon toolbar-search">
                <Search size={16} aria-hidden="true" />
                <Input
                  type="search"
                  placeholder="Search debts…"
                  aria-label="Search debts"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </div>
              <span className="table-count">Sorted for {strategy === 'avalanche' ? 'avalanche (APR high → low)' : 'snowball (balance low → high)'}</span>
            </div>
            {filtered.length === 0 ? (
              <EmptyState compact icon={<Search size={22} />} title="No debts match" description="Try a different search term." />
            ) : (
              <div className="table-scroll">
                <table className="data-table">
                  <caption className="sr-only">Debts with balances, interest rates and minimum payments</caption>
                  <thead>
                    <tr>
                      <th scope="col">Debt</th>
                      <th scope="col" className="num">Balance</th>
                      <th scope="col" className="num">APR</th>
                      <th scope="col" className="num">Minimum payment</th>
                      <th scope="col" className="num">Monthly interest</th>
                      <th scope="col" className="actions-col"><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((debt) => (
                      <tr key={debt.id}>
                        <td data-label="Debt">
                          <div className="cell-title">
                            {debt.name}
                            {debt.isDemo && <Badge tone="neutral" className="sample-chip">Sample</Badge>}
                          </div>
                        </td>
                        <td className="num" data-label="Balance">{money(debt.balance)}</td>
                        <td className="num" data-label="APR">{debt.apr}%</td>
                        <td className="num" data-label="Minimum payment">{money(debt.minimum)}</td>
                        <td className="num" data-label="Monthly interest">{money((debt.balance * (debt.apr / 100)) / 12)}</td>
                        <td className="row-actions">
                          <IconButton label={`Edit ${debt.name}`} size="sm" onClick={() => openEdit(debt)}>
                            <Pencil size={15} />
                          </IconButton>
                          <IconButton label={`Delete ${debt.name}`} size="sm" onClick={() => void onDelete(debt)}>
                            <Trash2 size={15} />
                          </IconButton>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <InfoNote tone="neutral" title="About these estimates">
            The simulation keeps your total monthly outlay fixed (minimums + extra), rolls freed-up minimums onto the next
            priority debt, and compounds interest monthly. Real lenders may calculate interest differently, and some loans
            charge prepayment fees — use this as a planning guide, not a payoff quote.
          </InfoNote>
        </>
      )}

      <Modal
        open={formOpen}
        onClose={closeForm}
        title={editingId ? 'Edit debt' : 'Add debt'}
        description="Enter the current balance, annual interest rate and minimum monthly payment."
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={closeForm}>Cancel</Button>
            <Button variant="primary" type="submit" form="debt-form">
              {editingId ? 'Save changes' : 'Add debt'}
            </Button>
          </>
        }
      >
        <form id="debt-form" onSubmit={onSubmit} noValidate>
          <FormGrid cols={2}>
            <Field label="Debt name" htmlFor="debt-name" error={errors.name} required className="span-2">
              <Input
                id="debt-name"
                placeholder="e.g. Credit card, Car loan, Education loan"
                value={form.name}
                maxLength={60}
                onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
                data-autofocus
              />
            </Field>
            <Field label="Outstanding balance" htmlFor="debt-balance" error={errors.balance} required>
              <Input
                id="debt-balance"
                type="number"
                inputMode="decimal"
                min="0.01"
                step="0.01"
                placeholder="0"
                value={form.balance}
                onChange={(event) => setForm((current) => ({ ...current, balance: event.target.value }))}
              />
            </Field>
            <Field label="Annual interest rate (APR %)" htmlFor="debt-apr" error={errors.apr} required hint="Use 0% for interest-free debt.">
              <Input
                id="debt-apr"
                type="number"
                inputMode="decimal"
                min="0"
                max="100"
                step="0.01"
                placeholder="e.g. 18.5"
                value={form.apr}
                onChange={(event) => setForm((current) => ({ ...current, apr: event.target.value }))}
              />
            </Field>
            <Field label="Minimum monthly payment" htmlFor="debt-minimum" error={errors.minimum} required className="span-2" hint="The amount your lender requires each month. Add any extra payment above in the payoff plan.">
              <Input
                id="debt-minimum"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                placeholder="0"
                value={form.minimum}
                onChange={(event) => setForm((current) => ({ ...current, minimum: event.target.value }))}
              />
            </Field>
          </FormGrid>
        </form>
      </Modal>
    </div>
  );
}
