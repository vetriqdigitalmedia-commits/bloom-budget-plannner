import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  CalendarClock,
  Download,
  HandCoins,
  Pencil,
  Plus,
  Search,
  Trash2,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type { Paycheck, Transaction } from '../types';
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
  Input,
  Modal,
  PageHeader,
  SectionTitle,
} from '../components/ui';
import { GroupedBarChart } from '../components/charts';
import {
  currentMonthKey,
  formatDate,
  isValidISODate,
  lastNMonths,
  monthKeyOf,
  monthLabel,
  shortMonthLabel,
  todayISO,
} from '../lib/dates';
import { uid } from '../lib/format';
import { paychecksCsv } from '../lib/csv';
import { csvErrorMessage, exportCsv } from '../lib/exports';
import { cashflowSeries, monthTotals } from '../lib/calc';

type PayFilter = 'all' | 'upcoming' | 'received';

interface PaycheckForm {
  source: string;
  amount: string;
  date: string;
}

const emptyForm = (): PaycheckForm => ({ source: '', amount: '', date: todayISO() });

export function IncomePage({ section }: { section?: string }) {
  const { state, update, toast, confirm } = useBloom();
  const { money, compact, settings } = useFormat();
  const locale = state.settings.locale;
  const today = todayISO();
  const month = currentMonthKey(today);

  const [expected, setExpected] = useState(String(state.settings.monthlyIncome || ''));
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<PayFilter>('all');

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<PaycheckForm>(emptyForm);
  const [alsoIncome, setAlsoIncome] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    setExpected(String(state.settings.monthlyIncome || ''));
  }, [state.settings.monthlyIncome]);

  const openCreate = () => {
    setEditingId(null);
    setForm(emptyForm());
    setAlsoIncome(true);
    setErrors({});
    setFormOpen(true);
  };

  useEffect(() => {
    if (section === 'new') {
      openCreate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section]);

  const openEdit = (item: Paycheck) => {
    setEditingId(item.id);
    setForm({ source: item.source, amount: String(item.amount), date: item.date });
    setAlsoIncome(false);
    setErrors({});
    setFormOpen(true);
  };

  const closeForm = () => {
    setFormOpen(false);
    setEditingId(null);
  };

  const sorted = useMemo(
    () => [...state.paychecks].sort((a, b) => b.date.localeCompare(a.date) || a.source.localeCompare(b.source)),
    [state.paychecks],
  );

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return sorted.filter((item) => {
      const upcoming = item.date > today;
      if (filter === 'upcoming' && !upcoming) return false;
      if (filter === 'received' && upcoming) return false;
      if (query && !item.source.toLowerCase().includes(query)) return false;
      return true;
    });
  }, [sorted, search, filter, today]);

  const incomeThisMonth = useMemo(() => monthTotals(state.transactions, month).income, [state.transactions, month]);
  const paychecksThisMonth = useMemo(
    () => state.paychecks.filter((item) => monthKeyOf(item.date) === month).reduce((sum, item) => sum + item.amount, 0),
    [state.paychecks, month],
  );
  const nextPayday = useMemo(
    () => [...state.paychecks].filter((item) => item.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0] ?? null,
    [state.paychecks, today],
  );

  const chart = useMemo(() => {
    const months = lastNMonths(month, 6);
    const series = cashflowSeries(state.transactions, months);
    return months.map((key, index) => ({
      label: shortMonthLabel(key, locale),
      fullLabel: monthLabel(key, locale),
      values: {
        received: series[index]?.income ?? 0,
        paychecks: state.paychecks.filter((item) => monthKeyOf(item.date) === key).reduce((sum, item) => sum + item.amount, 0),
      },
    }));
  }, [state.transactions, state.paychecks, month, locale]);

  const onSaveExpected = (event: FormEvent) => {
    event.preventDefault();
    const value = expected.trim() === '' ? 0 : Number(expected);
    if (!Number.isFinite(value) || value < 0) {
      toast('Enter a valid expected monthly income (zero or more).', 'error');
      return;
    }
    const clean = Math.round(value * 100) / 100;
    update((current) => ({ ...current, settings: { ...current.settings, monthlyIncome: clean } }));
    toast(clean > 0 ? `Expected monthly income set to ${money(clean)}.` : 'Expected monthly income cleared.', 'success');
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    const source = form.source.trim();
    const amount = Number(form.amount);
    if (!source) next.source = 'Add a source, e.g. Salary or Freelance client.';
    if (!form.amount.trim() || !Number.isFinite(amount) || amount <= 0) next.amount = 'Enter an amount above zero.';
    if (!isValidISODate(form.date)) next.date = 'Choose a valid pay date.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    const cleanAmount = Math.round(amount * 100) / 100;
    if (editingId) {
      update((current) => ({
        ...current,
        paychecks: current.paychecks.map((item) =>
          item.id === editingId ? { ...item, source, amount: cleanAmount, date: form.date, isDemo: false } : item,
        ),
      }));
      toast('Paycheck updated.');
    } else {
      const record: Paycheck = { id: uid('pay'), source, amount: cleanAmount, date: form.date };
      const extras: Transaction[] = alsoIncome
        ? [
            {
              id: uid('tx'),
              title: `${source} paycheck`,
              type: 'income',
              amount: cleanAmount,
              date: form.date,
              category: 'Salary',
              note: 'Added from Income & Paychecks',
            },
          ]
        : [];
      update((current) => ({
        ...current,
        paychecks: [record, ...current.paychecks],
        transactions: [...extras, ...current.transactions],
      }));
      toast(
        alsoIncome
          ? `Paycheck added and logged as income of ${money(cleanAmount)}.`
          : 'Paycheck added to your schedule.',
        'success',
      );
    }
    closeForm();
  };

  const onDelete = async (item: Paycheck) => {
    const ok = await confirm({
      title: 'Delete this paycheck?',
      message: (
        <>
          <strong>{item.source}</strong> ({money(item.amount)}) on {formatDate(item.date, locale)} will be removed from your
          payday schedule. Any income transaction you logged separately stays.
        </>
      ),
      confirmLabel: 'Delete paycheck',
      tone: 'danger',
    });
    if (!ok) return;
    update((current) => ({ ...current, paychecks: current.paychecks.filter((pay) => pay.id !== item.id) }));
    toast('Paycheck deleted.', 'info');
  };

  const onExport = () => {
    if (filtered.length === 0) {
      toast('No paychecks to export with these filters.', 'info');
      return;
    }
    const ok = exportCsv('paychecks', paychecksCsv({ ...state, paychecks: filtered }));
    toast(ok ? `Exported ${filtered.length} paycheck${filtered.length === 1 ? '' : 's'} to CSV.` : csvErrorMessage(), ok ? 'success' : 'error');
  };

  return (
    <div className="page">
      <PageHeader
        title="Income & Paychecks"
        description="Plan the money coming in and keep track of paydays."
        actions={
          <>
            <Button variant="secondary" icon={<Download size={16} />} onClick={onExport}>
              Export CSV
            </Button>
            <Button variant="primary" icon={<Plus size={17} />} onClick={openCreate}>
              Add paycheck
            </Button>
          </>
        }
      />

      <div className="stat-grid stat-grid-4">
        <div className="mini-stat mini-stat-primary">
          <span className="mini-stat-label"><TrendingUp size={15} aria-hidden="true" /> Expected monthly</span>
          <strong>{state.settings.monthlyIncome > 0 ? money(state.settings.monthlyIncome) : 'Not set'}</strong>
          <span className="mini-stat-hint">Your planning target</span>
        </div>
        <div className="mini-stat mini-stat-success">
          <span className="mini-stat-label"><Wallet size={15} aria-hidden="true" /> Income logged this month</span>
          <strong>{money(incomeThisMonth)}</strong>
          <span className="mini-stat-hint">{monthLabel(month, locale)}</span>
        </div>
        <div className="mini-stat mini-stat-info">
          <span className="mini-stat-label"><HandCoins size={15} aria-hidden="true" /> Paychecks this month</span>
          <strong>{money(paychecksThisMonth)}</strong>
          <span className="mini-stat-hint">
            {state.paychecks.filter((item) => monthKeyOf(item.date) === month).length} scheduled payday(s)
          </span>
        </div>
        <div className="mini-stat mini-stat-warning">
          <span className="mini-stat-label"><CalendarClock size={15} aria-hidden="true" /> Next payday</span>
          <strong>{nextPayday ? formatDate(nextPayday.date, locale, { day: 'numeric', month: 'short' }) : 'None scheduled'}</strong>
          <span className="mini-stat-hint">
            {nextPayday ? `${nextPayday.source} · ${money(nextPayday.amount)}` : 'Add an upcoming paycheck to see it here'}
          </span>
        </div>
      </div>

      <Card className="income-plan-card">
        <form onSubmit={onSaveExpected} className="income-plan">
          <div className="income-plan-text">
            <h2>Expected monthly income</h2>
            <p>
              Use your typical take-home pay as a planning anchor. It isn’t counted as received money — only logged transactions
              count toward income.
            </p>
          </div>
          <div className="income-plan-controls">
            <Field label={`Monthly target (${settings.currency})`} htmlFor="expected-income" className="income-plan-field">
              <Input
                id="expected-income"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                placeholder="e.g. 125000"
                value={expected}
                onChange={(event) => setExpected(event.target.value)}
              />
            </Field>
            <Button variant="secondary" type="submit">
              Save target
            </Button>
          </div>
        </form>
      </Card>

      <Card className="chart-card">
        <SectionTitle
          title="Income rhythm"
          subtitle="Income transactions compared with scheduled paychecks over six months"
        />
        <GroupedBarChart
          ariaLabel="Income logged and paychecks scheduled over the last six months"
          data={chart}
          series={[
            { key: 'received', label: 'Income logged', color: 'var(--chart-1)' },
            { key: 'paychecks', label: 'Paychecks scheduled', color: 'var(--chart-3)' },
          ]}
          formatValue={(value) => money(value)}
          formatAxis={compact}
          height={270}
          emptyMessage="Add income transactions or paychecks to see your rhythm."
        />
      </Card>

      <Card className="table-card">
        <div className="table-toolbar">
          <div className="input-with-icon toolbar-search">
            <Search size={16} aria-hidden="true" />
            <Input
              type="search"
              placeholder="Search paycheck sources…"
              aria-label="Search paychecks"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          <div className="table-toolbar-right">
            <select
              className="input select toolbar-select"
              aria-label="Filter paychecks"
              value={filter}
              onChange={(event) => setFilter(event.target.value as PayFilter)}
            >
              <option value="all">All paychecks</option>
              <option value="upcoming">Upcoming</option>
              <option value="received">Received</option>
            </select>
          </div>
        </div>
        {state.paychecks.length === 0 ? (
          <EmptyState
            icon={<HandCoins size={24} />}
            title="No paychecks scheduled"
            description="Add your salary or freelance paydays so Bloom can show your next payday and smooth out your cash-flow picture."
            action={
              <Button variant="primary" icon={<Plus size={16} />} onClick={openCreate}>
                Add your first paycheck
              </Button>
            }
          />
        ) : filtered.length === 0 ? (
          <EmptyState compact icon={<Search size={22} />} title="No paychecks match" description="Try another search or filter." />
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <caption className="sr-only">Scheduled paychecks</caption>
              <thead>
                <tr>
                  <th scope="col">Source</th>
                  <th scope="col">Pay date</th>
                  <th scope="col">Status</th>
                  <th scope="col" className="num">Amount</th>
                  <th scope="col" className="actions-col"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((item) => {
                  const upcoming = item.date > today;
                  return (
                    <tr key={item.id}>
                      <td data-label="Source">
                        <div className="cell-title">
                          {item.source}
                          {item.isDemo && <Badge tone="neutral" className="sample-chip">Sample</Badge>}
                        </div>
                      </td>
                      <td className="nowrap" data-label="Pay date">{formatDate(item.date, locale)}</td>
                      <td data-label="Status">
                        <Badge tone={upcoming ? 'info' : 'success'} dot>{upcoming ? 'Upcoming' : 'Received'}</Badge>
                      </td>
                      <td className="num amount amount-in" data-label="Amount">+{money(item.amount)}</td>
                      <td className="row-actions">
                        <IconButton label={`Edit paycheck from ${item.source}`} size="sm" onClick={() => openEdit(item)}>
                          <Pencil size={15} />
                        </IconButton>
                        <IconButton label={`Delete paycheck from ${item.source}`} size="sm" onClick={() => void onDelete(item)}>
                          <Trash2 size={15} />
                        </IconButton>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        open={formOpen}
        onClose={closeForm}
        title={editingId ? 'Edit paycheck' : 'Add paycheck'}
        description={editingId ? 'Update the source, amount or pay date.' : 'Schedule expected pay or record money already received.'}
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={closeForm}>Cancel</Button>
            <Button variant="primary" type="submit" form="paycheck-form">
              {editingId ? 'Save changes' : 'Add paycheck'}
            </Button>
          </>
        }
      >
        <form id="paycheck-form" onSubmit={onSubmit} noValidate>
          <FormGrid cols={2}>
            <Field label="Source" htmlFor="pay-source" error={errors.source} required className="span-2">
              <Input
                id="pay-source"
                placeholder="e.g. Salary, Freelance project, Rental income"
                value={form.source}
                maxLength={60}
                onChange={(event) => setForm((current) => ({ ...current, source: event.target.value }))}
                data-autofocus
              />
            </Field>
            <Field label={`Amount (${settings.currency})`} htmlFor="pay-amount" error={errors.amount} required>
              <Input
                id="pay-amount"
                type="number"
                inputMode="decimal"
                min="0.01"
                step="0.01"
                placeholder="0"
                value={form.amount}
                onChange={(event) => setForm((current) => ({ ...current, amount: event.target.value }))}
              />
            </Field>
            <Field label="Pay date" htmlFor="pay-date" error={errors.date} required>
              <Input
                id="pay-date"
                type="date"
                value={form.date}
                onChange={(event) => setForm((current) => ({ ...current, date: event.target.value }))}
              />
            </Field>
          </FormGrid>
          {!editingId && (
            <label className="check-row">
              <input
                type="checkbox"
                checked={alsoIncome}
                onChange={(event) => setAlsoIncome(event.target.checked)}
              />
              <span>
                <strong>Also log this as income</strong>
                <span>Adds an income transaction under “Salary” so it counts in reports and budgets.</span>
              </span>
            </label>
          )}
        </form>
      </Modal>
    </div>
  );
}
