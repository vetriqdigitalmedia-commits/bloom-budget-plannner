import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  CalendarCheck2,
  Download,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { EmergencyTargetMonths, EmergencyTransaction, EmergencyTxType } from '../types';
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
  ProgressBar,
  SectionTitle,
  SegmentedControl,
  Select,
  Textarea,
} from '../components/ui';
import { LineAreaChart } from '../components/charts';
import { calculateEmergency, emergencyProjection } from '../lib/calc';
import { formatDate, isValidISODate, todayISO } from '../lib/dates';
import { LIMITS } from '../lib/constants';
import { clamp, uid } from '../lib/format';
import { emergencyCsv } from '../lib/csv';
import { csvErrorMessage, exportCsv } from '../lib/exports';

interface PlanForm {
  essentials: string;
  months: EmergencyTargetMonths;
  contribution: string;
  opening: string;
}

interface TxForm {
  type: EmergencyTxType;
  amount: string;
  date: string;
  note: string;
}

const emptyTx = (): TxForm => ({ type: 'contribution', amount: '', date: todayISO(), note: '' });

function toPlanForm(settings: { monthlyEssentialExpenses: number; targetMonths: EmergencyTargetMonths; plannedMonthlyContribution: number; openingBalance: number }): PlanForm {
  return {
    essentials: settings.monthlyEssentialExpenses ? String(settings.monthlyEssentialExpenses) : '',
    months: settings.targetMonths,
    contribution: settings.plannedMonthlyContribution ? String(settings.plannedMonthlyContribution) : '',
    opening: settings.openingBalance ? String(settings.openingBalance) : '',
  };
}

export function EmergencyPage() {
  const { state, update, toast, confirm } = useBloom();
  const { money, compact, settings } = useFormat();
  const locale = state.settings.locale;
  const today = todayISO();

  const [plan, setPlan] = useState<PlanForm>(() => toPlanForm(state.emergency));
  const [planErrors, setPlanErrors] = useState<Record<string, string>>({});
  const [planDirty, setPlanDirty] = useState(false);

  useEffect(() => {
    if (!planDirty) setPlan(toPlanForm(state.emergency));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.emergency]);

  const [txOpen, setTxOpen] = useState(false);
  const [editingTxId, setEditingTxId] = useState<string | null>(null);
  const [txForm, setTxForm] = useState<TxForm>(emptyTx);
  const [txErrors, setTxErrors] = useState<Record<string, string>>({});
  const [txSearch, setTxSearch] = useState('');
  const [txTypeFilter, setTxTypeFilter] = useState<'all' | EmergencyTxType>('all');

  const result = useMemo(
    () => calculateEmergency(state.emergency, state.emergencyTransactions, today),
    [state.emergency, state.emergencyTransactions, today],
  );

  const projection = useMemo(() => emergencyProjection(result, today, 60), [result, today]);

  const coveredMonths = state.emergency.monthlyEssentialExpenses > 0 ? result.balance / state.emergency.monthlyEssentialExpenses : null;

  const onSavePlan = (event: FormEvent) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    const essentials = plan.essentials.trim() === '' ? 0 : Number(plan.essentials);
    const contribution = plan.contribution.trim() === '' ? 0 : Number(plan.contribution);
    const opening = plan.opening.trim() === '' ? 0 : Number(plan.opening);
    if (!Number.isFinite(essentials) || essentials < 0) next.essentials = 'Enter zero or a positive amount.';
    if (!Number.isFinite(contribution) || contribution < 0) next.contribution = 'Enter zero or a positive amount.';
    if (!Number.isFinite(opening) || opening < 0) next.opening = 'Enter zero or a positive amount.';
    setPlanErrors(next);
    if (Object.keys(next).length > 0) return;

    update((current) => ({
      ...current,
      emergency: {
        ...current.emergency,
        monthlyEssentialExpenses: Math.round(Math.min(essentials, LIMITS.amountMax) * 100) / 100,
        targetMonths: plan.months,
        plannedMonthlyContribution: Math.round(Math.min(contribution, LIMITS.amountMax) * 100) / 100,
        openingBalance: Math.round(Math.min(opening, LIMITS.amountMax) * 100) / 100,
        isDemo: false,
      },
    }));
    setPlanDirty(false);
    toast('Emergency fund plan saved.');
  };

  const openTxCreate = () => {
    setEditingTxId(null);
    setTxForm(emptyTx());
    setTxErrors({});
    setTxOpen(true);
  };

  const openTxEdit = (item: EmergencyTransaction) => {
    setEditingTxId(item.id);
    setTxForm({ type: item.type, amount: String(item.amount), date: item.date, note: item.note ?? '' });
    setTxErrors({});
    setTxOpen(true);
  };

  const closeTx = () => {
    setTxOpen(false);
    setEditingTxId(null);
  };

  const onTxSubmit = (event: FormEvent) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    const amount = Number(txForm.amount);
    if (!txForm.amount.trim() || !Number.isFinite(amount) || amount <= 0) next.amount = 'Enter an amount above zero.';
    if (!isValidISODate(txForm.date)) next.date = 'Choose a valid date.';
    setTxErrors(next);
    if (Object.keys(next).length > 0) return;

    const cleanAmount = Math.round(clamp(amount, 0.01, LIMITS.amountMax) * 100) / 100;
    const note = txForm.note.trim() || undefined;
    if (editingTxId) {
      update((current) => ({
        ...current,
        emergencyTransactions: current.emergencyTransactions.map((item) =>
          item.id === editingTxId ? { ...item, type: txForm.type, amount: cleanAmount, date: txForm.date, note, isDemo: false } : item,
        ),
      }));
      toast('Emergency fund entry updated.');
    } else {
      const record: EmergencyTransaction = {
        id: uid('emg'),
        type: txForm.type,
        amount: cleanAmount,
        date: txForm.date,
        note,
      };
      update((current) => ({ ...current, emergencyTransactions: [record, ...current.emergencyTransactions] }));
      toast(
        txForm.type === 'contribution'
          ? `Added ${money(cleanAmount)} to your emergency fund.`
          : `Recorded a withdrawal of ${money(cleanAmount)} from your emergency fund.`,
        'success',
      );
    }
    closeTx();
  };

  const onTxDelete = async (item: EmergencyTransaction) => {
    const ok = await confirm({
      title: 'Delete this emergency fund entry?',
      message: (
        <>
          The {item.type === 'contribution' ? 'contribution' : 'withdrawal'} of <strong>{money(item.amount)}</strong> on{' '}
          {formatDate(item.date, locale)} will be removed. Your balance recalculates immediately.
        </>
      ),
      confirmLabel: 'Delete entry',
      tone: 'danger',
    });
    if (!ok) return;
    update((current) => ({
      ...current,
      emergencyTransactions: current.emergencyTransactions.filter((tx) => tx.id !== item.id),
    }));
    toast('Entry deleted.', 'info');
  };

  const filteredTx = useMemo(() => {
    const query = txSearch.trim().toLowerCase();
    return [...state.emergencyTransactions]
      .filter((item) => {
        if (txTypeFilter !== 'all' && item.type !== txTypeFilter) return false;
        if (query && !`${item.note ?? ''} ${item.date} ${item.type}`.toLowerCase().includes(query)) return false;
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  }, [state.emergencyTransactions, txSearch, txTypeFilter]);

  const onExport = () => {
    if (state.emergencyTransactions.length === 0) {
      toast('No contributions or withdrawals to export yet.', 'info');
      return;
    }
    const ok = exportCsv('emergency-fund', emergencyCsv({ ...state, emergencyTransactions: filteredTx.length > 0 ? filteredTx : state.emergencyTransactions }));
    toast(ok ? `Exported ${filteredTx.length || state.emergencyTransactions.length} emergency fund entries to CSV.` : csvErrorMessage(), ok ? 'success' : 'error');
  };

  const chartLabels = projection.map((point, index) => {
    if (index === 0) return 'Now';
    return formatDate(point.date, locale, { month: 'short', year: '2-digit' });
  });
  const projectedValues = projection.map((point) => point.value);
  const targetValues = projection.map((point) => point.target);
  const projectionCapped = result.monthsRemaining !== null && result.monthsRemaining > 60 && !result.funded;

  return (
    <div className="page">
      <PageHeader
        title="Emergency Fund"
        description="Build a cushion that turns surprises into inconveniences."
        actions={
          <>
            <Button variant="secondary" icon={<Download size={16} />} onClick={onExport}>
              Export CSV
            </Button>
            <Button variant="primary" icon={<Plus size={17} />} onClick={openTxCreate}>
              Add contribution
            </Button>
          </>
        }
      />

      <div className="stat-grid stat-grid-4">
        <div className="mini-stat mini-stat-primary">
          <span className="mini-stat-label">Recommended target</span>
          <strong>{result.target > 0 ? money(result.target) : 'Not set'}</strong>
          <span className="mini-stat-hint">
            {result.target > 0
              ? `${state.emergency.targetMonths} months × ${money(state.emergency.monthlyEssentialExpenses)} essentials`
              : 'Add your monthly essentials below'}
          </span>
        </div>
        <div className="mini-stat mini-stat-success">
          <span className="mini-stat-label">Current balance</span>
          <strong>{money(result.balance)}</strong>
          <span className="mini-stat-hint">
            {coveredMonths !== null ? `Covers ${coveredMonths.toFixed(1)} month${coveredMonths === 1 ? '' : 's'} of essentials` : 'Add transactions to grow it'}
          </span>
        </div>
        <div className={`mini-stat ${result.funded && result.target > 0 ? 'mini-stat-success' : 'mini-stat-warning'}`}>
          <span className="mini-stat-label">Still needed</span>
          <strong>{result.target > 0 ? money(result.remaining) : '—'}</strong>
          <span className="mini-stat-hint">
            {result.target > 0 ? `${Math.round(Math.min(1, result.progress) * 100)}% funded` : 'Target depends on your essentials'}
          </span>
        </div>
        <div className="mini-stat mini-stat-info">
          <span className="mini-stat-label">Estimated completion</span>
          <strong>
            {result.funded && result.target > 0
              ? 'Fully funded'
              : result.completionDate
                ? formatDate(result.completionDate, locale, { month: 'short', year: 'numeric' })
                : 'Set a monthly plan'}
          </strong>
          <span className="mini-stat-hint">
            {result.funded && result.target > 0
              ? 'Your cushion is ready'
              : result.monthsRemaining !== null
                ? `About ${result.monthsRemaining} month${result.monthsRemaining === 1 ? '' : 's'} at ${money(result.plannedMonthly)}/mo`
                : 'Add a planned monthly contribution'}
          </span>
        </div>
      </div>

      <div className="dash-grid dash-grid-emergency">
        <Card className="emergency-progress-card">
          <SectionTitle
            title="Your cushion"
            subtitle={
              result.target > 0
                ? result.funded
                  ? `Fully funded — ${money(result.balance)} set aside, ${money(Math.max(0, result.balance - result.target))} beyond the target.`
                  : `${money(result.balance)} of ${money(result.target)} · ${money(result.remaining)} to go.`
                : 'Save your plan below to see progress against your target.'
            }
            action={
              result.target > 0 && result.funded ? <Badge tone="success" dot>Goal reached</Badge> : undefined
            }
          />
          <div className="emergency-progress-wrap">
            <div className="emergency-progress-bar">
              <ProgressBar
                value={result.target > 0 ? result.progress : 0}
                tone={result.funded && result.target > 0 ? 'success' : 'primary'}
                label="Emergency fund progress"
                size="lg"
              />
              <span className="emergency-progress-pct">
                {result.target > 0 ? `${Math.round(result.progress * 100)}%` : '0%'}
              </span>
            </div>
            <div className="emergency-breakdown">
              <div>
                <span>Opening balance</span>
                <strong>{money(result.opening)}</strong>
              </div>
              <div>
                <span>Contributions</span>
                <strong className="amount-in">+{money(result.contributed)}</strong>
              </div>
              <div>
                <span>Withdrawals</span>
                <strong className="amount-out">−{money(result.withdrawn)}</strong>
              </div>
              <div>
                <span>Months covered</span>
                <strong>{coveredMonths !== null ? `${coveredMonths.toFixed(1)} of ${state.emergency.targetMonths}` : '—'}</strong>
              </div>
            </div>
          </div>

          <div className="emergency-chart">
            <SectionTitle
              title="Projected growth"
              subtitle={
                result.target <= 0
                  ? 'Add your essentials and plan to project your progress.'
                  : result.funded
                    ? 'Target reached — no further contributions are required.'
                    : result.plannedMonthly <= 0
                      ? 'Set a planned monthly contribution to see when you’ll reach the target.'
                      : `At ${money(result.plannedMonthly)} per month${projectionCapped ? ' (chart shows the first 5 years)' : ''}.`
              }
            />
            {result.target > 0 && result.plannedMonthly > 0 && !result.funded ? (
              <LineAreaChart
                ariaLabel="Projected emergency fund balance against target"
                labels={chartLabels}
                series={[
                  { name: 'Projected balance', color: 'var(--chart-1)', values: projectedValues, fill: true },
                  { name: 'Target', color: 'var(--chart-4)', values: targetValues, dashed: true },
                ]}
                formatValue={(value) => money(value)}
                formatAxis={compact}
                height={260}
              />
            ) : result.target > 0 ? (
              <div className="chart-empty">
                {result.funded
                  ? 'You’ve reached your target — anything extra is a bonus buffer.'
                  : 'Enter a planned monthly contribution in your plan to project your completion date.'}
              </div>
            ) : (
              <div className="chart-empty">Set your monthly essentials and target months to unlock the projection.</div>
            )}
          </div>
        </Card>

        <Card className="emergency-plan-card">
          <SectionTitle title="Your plan" subtitle="Tune the assumptions and save them to your workspace." />
          <form onSubmit={onSavePlan} noValidate className="stack-md">
            <Field
              label={`Monthly essential expenses (${settings.currency})`}
              htmlFor="emg-essentials"
              error={planErrors.essentials}
              hint="Rent, groceries, utilities, transport, EMIs, insurance — the must-pay basics for one month."
            >
              <Input
                id="emg-essentials"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                placeholder="e.g. 60000"
                value={plan.essentials}
                onChange={(event) => {
                  setPlanDirty(true);
                  setPlan((current) => ({ ...current, essentials: event.target.value }));
                }}
              />
            </Field>

            <div className="field">
              <span className="field-label" id="emg-months-label">Target cushion</span>
              <SegmentedControl
                ariaLabel="Target months of expenses"
                fullWidth
                value={String(plan.months)}
                onChange={(value) => {
                  setPlanDirty(true);
                  setPlan((current) => ({ ...current, months: Number(value) as EmergencyTargetMonths }));
                }}
                options={[
                  { value: '3', label: '3 months' },
                  { value: '6', label: '6 months' },
                  { value: '12', label: '12 months' },
                ]}
              />
              <div className="field-hint">
                3 months for stable dual incomes, 6 for most households, 12 for single or variable income.
              </div>
            </div>

            <Field
              label={`Planned monthly contribution (${settings.currency})`}
              htmlFor="emg-contribution"
              error={planErrors.contribution}
              hint="Used to estimate your completion date."
            >
              <Input
                id="emg-contribution"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                placeholder="e.g. 10000"
                value={plan.contribution}
                onChange={(event) => {
                  setPlanDirty(true);
                  setPlan((current) => ({ ...current, contribution: event.target.value }));
                }}
              />
            </Field>

            <Field
              label={`Opening balance (${settings.currency})`}
              htmlFor="emg-opening"
              error={planErrors.opening}
              hint="Money already set aside before you started logging contributions here."
            >
              <Input
                id="emg-opening"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                placeholder="0"
                value={plan.opening}
                onChange={(event) => {
                  setPlanDirty(true);
                  setPlan((current) => ({ ...current, opening: event.target.value }));
                }}
              />
            </Field>

            <div className="plan-preview">
              <span>Recommended target</span>
              <strong>
                {money((Number(plan.essentials) || 0) * plan.months)}
              </strong>
            </div>

            <Button variant="primary" type="submit" fullWidth icon={<ShieldCheck size={17} />}>
              {planDirty ? 'Save plan changes' : 'Save plan'}
            </Button>
          </form>
          <InfoNote tone="neutral" className="emergency-note">
            Projections assume contributions arrive monthly with no withdrawals and no interest earned — a simple planning
            estimate, not a promise.
          </InfoNote>
        </Card>
      </div>

      <Card className="table-card">
        <div className="table-card-head">
          <SectionTitle
            title="Contributions & withdrawals"
            subtitle={`${state.emergencyTransactions.length} entr${state.emergencyTransactions.length === 1 ? 'y' : 'ies'} recorded`}
            action={
              <Button variant="primary" size="sm" icon={<Plus size={15} />} onClick={openTxCreate}>
                Add entry
              </Button>
            }
          />
        </div>
        {state.emergencyTransactions.length === 0 ? (
          <EmptyState
            compact
            icon={<ShieldCheck size={22} />}
            title="No contributions or withdrawals yet"
            description="Log money you move into your emergency fund — and anything you need to take out."
            action={
              <Button variant="primary" size="sm" icon={<Plus size={15} />} onClick={openTxCreate}>
                Add first contribution
              </Button>
            }
          />
        ) : (
          <>
            <div className="table-toolbar">
              <div className="input-with-icon toolbar-search">
                <Search size={16} aria-hidden="true" />
                <Input
                  type="search"
                  placeholder="Search notes or dates…"
                  aria-label="Search emergency fund entries"
                  value={txSearch}
                  onChange={(event) => setTxSearch(event.target.value)}
                />
              </div>
              <Select
                aria-label="Filter by entry type"
                value={txTypeFilter}
                onChange={(event) => setTxTypeFilter(event.target.value as 'all' | EmergencyTxType)}
                className="toolbar-select"
              >
                <option value="all">All entries</option>
                <option value="contribution">Contributions</option>
                <option value="withdrawal">Withdrawals</option>
              </Select>
            </div>
            {filteredTx.length === 0 ? (
              <EmptyState compact icon={<Search size={22} />} title="No entries match" description="Try another search or filter." />
            ) : (
              <div className="table-scroll">
                <table className="data-table">
                  <caption className="sr-only">Emergency fund contributions and withdrawals</caption>
                  <thead>
                    <tr>
                      <th scope="col">Date</th>
                      <th scope="col">Type</th>
                      <th scope="col">Note</th>
                      <th scope="col" className="num">Amount</th>
                      <th scope="col" className="actions-col"><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredTx.map((item) => (
                      <tr key={item.id}>
                        <td className="nowrap" data-label="Date">{formatDate(item.date, locale)}</td>
                        <td data-label="Type">
                          <Badge tone={item.type === 'contribution' ? 'success' : 'warning'} dot>
                            {item.type === 'contribution' ? 'Contribution' : 'Withdrawal'}
                          </Badge>
                        </td>
                        <td data-label="Note">
                          <div className="cell-title">
                            {item.note || <span className="cell-muted">No note</span>}
                            {item.isDemo && <Badge tone="neutral" className="sample-chip">Sample</Badge>}
                          </div>
                        </td>
                        <td
                          className={`num amount ${item.type === 'contribution' ? 'amount-in' : 'amount-out'}`}
                          data-label="Amount"
                        >
                          {item.type === 'contribution' ? '+' : '−'}{money(item.amount)}
                        </td>
                        <td className="row-actions">
                          <IconButton label="Edit entry" size="sm" onClick={() => openTxEdit(item)}>
                            <Pencil size={15} />
                          </IconButton>
                          <IconButton label="Delete entry" size="sm" onClick={() => void onTxDelete(item)}>
                            <Trash2 size={15} />
                          </IconButton>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </Card>

      <Modal
        open={txOpen}
        onClose={closeTx}
        title={editingTxId ? 'Edit emergency fund entry' : 'Add emergency fund entry'}
        description="Contributions increase your balance; withdrawals reduce it."
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={closeTx}>Cancel</Button>
            <Button variant="primary" type="submit" form="emg-tx-form">
              {editingTxId ? 'Save changes' : txForm.type === 'contribution' ? 'Add contribution' : 'Record withdrawal'}
            </Button>
          </>
        }
      >
        <form id="emg-tx-form" onSubmit={onTxSubmit} noValidate>
          <FormGrid cols={2}>
            <Field label="Entry type" htmlFor="emg-tx-type" className="span-2">
              <SegmentedControl<EmergencyTxType>
                ariaLabel="Entry type"
                fullWidth
                value={txForm.type}
                onChange={(next) => setTxForm((current) => ({ ...current, type: next }))}
                options={[
                  { value: 'contribution', label: 'Contribution', icon: <ArrowUpCircle size={16} /> },
                  { value: 'withdrawal', label: 'Withdrawal', icon: <ArrowDownCircle size={16} /> },
                ]}
              />
            </Field>
            <Field label={`Amount (${settings.currency})`} htmlFor="emg-tx-amount" error={txErrors.amount} required>
              <Input
                id="emg-tx-amount"
                type="number"
                inputMode="decimal"
                min="0.01"
                step="0.01"
                placeholder="0"
                value={txForm.amount}
                onChange={(event) => setTxForm((current) => ({ ...current, amount: event.target.value }))}
                data-autofocus
              />
            </Field>
            <Field label="Date" htmlFor="emg-tx-date" error={txErrors.date} required>
              <Input
                id="emg-tx-date"
                type="date"
                value={txForm.date}
                onChange={(event) => setTxForm((current) => ({ ...current, date: event.target.value }))}
              />
            </Field>
            <Field label="Note" htmlFor="emg-tx-note" optional className="span-2">
              <Textarea
                id="emg-tx-note"
                rows={2}
                placeholder={txForm.type === 'contribution' ? 'e.g. Monthly transfer from salary' : 'e.g. Car repair'}
                value={txForm.note}
                maxLength={160}
                onChange={(event) => setTxForm((current) => ({ ...current, note: event.target.value }))}
              />
            </Field>
          </FormGrid>
          {txForm.type === 'withdrawal' && (
            <InfoNote tone="warning" className="emergency-note">
              Withdrawals reduce your balance. If the balance would go below zero, Bloom stops at zero — check your opening
              balance and past contributions if that happens.
            </InfoNote>
          )}
          {txForm.type === 'contribution' && (
            <p className="form-hint form-hint-block">
              <CalendarCheck2 size={14} aria-hidden="true" /> Tip: log contributions as they happen to keep your completion
              estimate accurate.
            </p>
          )}
        </form>
      </Modal>
    </div>
  );
}
