import { useMemo, useState, type FormEvent } from 'react';
import { Download, Pencil, Plus, Search, ShoppingBag, Trash2, Wallet } from 'lucide-react';
import type { Envelope } from '../types';
import { useBloom } from '../store/BloomProvider';
import { useFormat } from '../components/useFormat';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  IconButton,
  Input,
  Modal,
  PageHeader,
  ProgressBar,
  SectionTitle,
} from '../components/ui';
import { GroupedBarChart } from '../components/charts';
import { ENVELOPE_SUGGESTIONS, LIMITS } from '../lib/constants';
import { clamp, uid } from '../lib/format';
import { envelopesCsv } from '../lib/csv';
import { csvErrorMessage, exportCsv } from '../lib/exports';

interface EnvelopeForm {
  name: string;
  amount: string;
  used: string;
}

const emptyForm = (): EnvelopeForm => ({ name: '', amount: '', used: '' });

export function EnvelopesPage() {
  const { state, update, toast, confirm } = useBloom();
  const { money, compact, settings } = useFormat();

  const [search, setSearch] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<EnvelopeForm>(emptyForm);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const [spendTarget, setSpendTarget] = useState<Envelope | null>(null);
  const [spendAmount, setSpendAmount] = useState('');
  const [spendError, setSpendError] = useState<string | null>(null);

  const sorted = useMemo(
    () => [...state.envelopes].sort((a, b) => a.category.localeCompare(b.category)),
    [state.envelopes],
  );
  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();
    return sorted.filter((item) => !query || item.category.toLowerCase().includes(query));
  }, [sorted, search]);

  const totals = useMemo(() => {
    let allocated = 0;
    let used = 0;
    let over = 0;
    for (const item of state.envelopes) {
      allocated += item.amount;
      used += item.used;
      if (item.used > item.amount) over += 1;
    }
    const remaining = state.envelopes.reduce((sum, item) => sum + Math.max(0, item.amount - item.used), 0);
    return { allocated, used, remaining, over };
  }, [state.envelopes]);

  const openCreate = () => {
    setEditingId(null);
    setForm(emptyForm());
    setErrors({});
    setFormOpen(true);
  };

  const openEdit = (item: Envelope) => {
    setEditingId(item.id);
    setForm({ name: item.category, amount: String(item.amount), used: String(item.used) });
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
    const amount = Number(form.amount);
    const used = form.used.trim() === '' ? 0 : Number(form.used);
    if (!name) next.name = 'Name this envelope, e.g. Groceries.';
    else if (
      state.envelopes.some(
        (item) => item.id !== editingId && item.category.trim().toLowerCase() === name.toLowerCase(),
      )
    ) {
      next.name = 'An envelope with this name already exists.';
    }
    if (!form.amount.trim() || !Number.isFinite(amount) || amount <= 0) next.amount = 'Set aside an amount above zero.';
    if (!Number.isFinite(used) || used < 0) next.used = 'Used amount cannot be negative.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    const cleanAmount = Math.round(clamp(amount, 0.01, LIMITS.amountMax) * 100) / 100;
    const cleanUsed = Math.round(clamp(used, 0, LIMITS.amountMax) * 100) / 100;
    if (editingId) {
      update((current) => ({
        ...current,
        envelopes: current.envelopes.map((item) =>
          item.id === editingId ? { ...item, category: name, amount: cleanAmount, used: cleanUsed, isDemo: false } : item,
        ),
      }));
      toast('Envelope updated.');
    } else {
      const record: Envelope = { id: uid('env'), category: name, amount: cleanAmount, used: cleanUsed };
      update((current) => ({ ...current, envelopes: [...current.envelopes, record] }));
      toast(`“${name}” envelope created.`);
    }
    closeForm();
  };

  const onDelete = async (item: Envelope) => {
    const ok = await confirm({
      title: 'Delete this envelope?',
      message: (
        <>
          The <strong>{item.category}</strong> envelope ({money(item.amount)} set aside) will be removed. Your transactions
          aren’t affected.
        </>
      ),
      confirmLabel: 'Delete envelope',
      tone: 'danger',
    });
    if (!ok) return;
    update((current) => ({ ...current, envelopes: current.envelopes.filter((env) => env.id !== item.id) }));
    toast('Envelope deleted.', 'info');
  };

  const openSpend = (item: Envelope) => {
    setSpendTarget(item);
    setSpendAmount('');
    setSpendError(null);
  };

  const onSpend = (event: FormEvent) => {
    event.preventDefault();
    if (!spendTarget) return;
    const amount = Number(spendAmount);
    if (!spendAmount.trim() || !Number.isFinite(amount) || amount <= 0) {
      setSpendError('Enter an amount above zero.');
      return;
    }
    const nextUsed = Math.round((spendTarget.used + amount) * 100) / 100;
    update((current) => ({
      ...current,
      envelopes: current.envelopes.map((item) =>
        item.id === spendTarget.id ? { ...item, used: nextUsed, isDemo: false } : item,
      ),
    }));
    const remaining = spendTarget.amount - nextUsed;
    toast(
      remaining < 0
        ? `Logged ${money(amount)} from ${spendTarget.category}. It’s now ${money(Math.abs(remaining))} over the envelope.`
        : `Logged ${money(amount)} from ${spendTarget.category}. ${money(remaining)} remains.`,
      remaining < 0 ? 'info' : 'success',
    );
    setSpendTarget(null);
  };

  const onExport = () => {
    if (state.envelopes.length === 0) {
      toast('No envelopes to export yet.', 'info');
      return;
    }
    const ok = exportCsv('envelopes', envelopesCsv(state));
    toast(ok ? `Exported ${state.envelopes.length} envelope${state.envelopes.length === 1 ? '' : 's'} to CSV.` : csvErrorMessage(), ok ? 'success' : 'error');
  };

  const chartData = sorted.map((item) => ({
    label: item.category.length > 10 ? `${item.category.slice(0, 9)}…` : item.category,
    fullLabel: item.category,
    values: { setAside: item.amount, used: item.used },
  }));

  return (
    <div className="page">
      <PageHeader
        title="Cash Envelopes"
        description="Set money aside for the things you spend on every month."
        actions={
          <>
            <Button variant="secondary" icon={<Download size={16} />} onClick={onExport}>
              Export CSV
            </Button>
            <Button variant="primary" icon={<Plus size={17} />} onClick={openCreate}>
              Add envelope
            </Button>
          </>
        }
      />

      <div className="stat-grid stat-grid-4">
        <div className="mini-stat mini-stat-primary">
          <span className="mini-stat-label">Set aside</span>
          <strong>{money(totals.allocated)}</strong>
          <span className="mini-stat-hint">{state.envelopes.length} envelope{state.envelopes.length === 1 ? '' : 's'}</span>
        </div>
        <div className="mini-stat mini-stat-warning">
          <span className="mini-stat-label">Used</span>
          <strong>{money(totals.used)}</strong>
          <span className="mini-stat-hint">{totals.allocated > 0 ? `${Math.round((totals.used / totals.allocated) * 100)}% of set-aside total` : 'Nothing recorded yet'}</span>
        </div>
        <div className="mini-stat mini-stat-success">
          <span className="mini-stat-label">Remaining</span>
          <strong>{money(totals.remaining)}</strong>
          <span className="mini-stat-hint">Across all envelopes</span>
        </div>
        <div className={`mini-stat ${totals.over > 0 ? 'mini-stat-danger' : 'mini-stat-info'}`}>
          <span className="mini-stat-label">Over envelope</span>
          <strong>{totals.over}</strong>
          <span className="mini-stat-hint">{totals.over > 0 ? 'Top up or adjust these envelopes' : 'Every envelope is within its amount'}</span>
        </div>
      </div>

      {sorted.length > 0 && (
        <Card className="chart-card">
          <SectionTitle title="Envelope overview" subtitle="What you set aside compared with what you’ve used" />
          <GroupedBarChart
            ariaLabel="Amount set aside and used for each envelope"
            data={chartData}
            series={[
              { key: 'setAside', label: 'Set aside', color: 'var(--chart-1)' },
              { key: 'used', label: 'Used', color: 'var(--chart-2)' },
            ]}
            formatValue={(value) => money(value)}
            formatAxis={compact}
            height={260}
            emptyMessage="Add an envelope to see the comparison."
          />
        </Card>
      )}

      <Card className="table-card">
        {state.envelopes.length === 0 ? (
          <EmptyState
            icon={<Wallet size={24} />}
            title="No cash envelopes yet"
            description="Envelopes are a simple way to cap spending: set aside an amount for groceries, eating out or transport, then log what you use."
            action={
              <Button variant="primary" icon={<Plus size={16} />} onClick={openCreate}>
                Create your first envelope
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
                  placeholder="Search envelopes…"
                  aria-label="Search envelopes"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </div>
              <span className="table-count">{visible.length} of {sorted.length} envelopes</span>
            </div>
            {visible.length === 0 ? (
              <EmptyState compact icon={<Search size={22} />} title="No envelopes match" description="Try a different search term." />
            ) : (
              <div className="table-scroll">
                <table className="data-table">
                  <caption className="sr-only">Cash envelopes with amounts set aside and used</caption>
                  <thead>
                    <tr>
                      <th scope="col">Envelope</th>
                      <th scope="col" className="num">Set aside</th>
                      <th scope="col" className="num">Used</th>
                      <th scope="col" className="num">Remaining</th>
                      <th scope="col" className="progress-col">Progress</th>
                      <th scope="col" className="actions-col"><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((item) => {
                      const remaining = item.amount - item.used;
                      const ratio = item.amount > 0 ? item.used / item.amount : 0;
                      const over = remaining < 0;
                      return (
                        <tr key={item.id}>
                          <td data-label="Envelope">
                            <div className="cell-title">
                              {item.category}
                              {item.isDemo && <Badge tone="neutral" className="sample-chip">Sample</Badge>}
                              {over && <Badge tone="danger">Over</Badge>}
                            </div>
                          </td>
                          <td className="num" data-label="Set aside">{money(item.amount)}</td>
                          <td className="num" data-label="Used">{money(item.used)}</td>
                          <td className={`num ${over ? 'amount-out' : ''}`} data-label="Remaining">
                            {over ? `−${money(Math.abs(remaining))}` : money(remaining)}
                          </td>
                          <td className="progress-col" data-label="Progress">
                            <div className="budget-progress">
                              <ProgressBar value={ratio} tone={over ? 'danger' : ratio >= 0.85 ? 'warning' : 'primary'} label={`${item.category} used`} size="sm" />
                              <span className={`budget-progress-label ${over ? 'is-over' : ''}`}>{Math.round(ratio * 100)}%</span>
                            </div>
                          </td>
                          <td className="row-actions">
                            <IconButton label={`Log spending from ${item.category}`} size="sm" onClick={() => openSpend(item)}>
                              <ShoppingBag size={15} />
                            </IconButton>
                            <IconButton label={`Edit ${item.category} envelope`} size="sm" onClick={() => openEdit(item)}>
                              <Pencil size={15} />
                            </IconButton>
                            <IconButton label={`Delete ${item.category} envelope`} size="sm" onClick={() => void onDelete(item)}>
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
          </>
        )}
      </Card>

      <Modal
        open={formOpen}
        onClose={closeForm}
        title={editingId ? 'Edit envelope' : 'Add cash envelope'}
        description="Set aside money for a spending area, then log what you use."
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={closeForm}>Cancel</Button>
            <Button variant="primary" type="submit" form="envelope-form">
              {editingId ? 'Save changes' : 'Add envelope'}
            </Button>
          </>
        }
      >
        <form id="envelope-form" onSubmit={onSubmit} noValidate className="stack-md">
          <Field label="Envelope name" htmlFor="env-name" error={errors.name} required hint="For example: Groceries, Eating out, Transport.">
            <Input
              id="env-name"
              list="envelope-suggestions"
              value={form.name}
              placeholder="e.g. Groceries"
              maxLength={40}
              onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
              data-autofocus
            />
            <datalist id="envelope-suggestions">
              {ENVELOPE_SUGGESTIONS.map((item) => (
                <option key={item} value={item} />
              ))}
            </datalist>
          </Field>
          <Field label={`Set aside (${settings.currency})`} htmlFor="env-amount" error={errors.amount} required>
            <Input
              id="env-amount"
              type="number"
              inputMode="decimal"
              min="0.01"
              step="0.01"
              placeholder="e.g. 8000"
              value={form.amount}
              onChange={(event) => setForm((current) => ({ ...current, amount: event.target.value }))}
            />
          </Field>
          <Field label="Used so far" htmlFor="env-used" error={errors.used} optional hint="Leave blank to start at zero. You can also log spending from the table later.">
            <Input
              id="env-used"
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              placeholder="0"
              value={form.used}
              onChange={(event) => setForm((current) => ({ ...current, used: event.target.value }))}
            />
          </Field>
        </form>
      </Modal>

      <Modal
        open={spendTarget !== null}
        onClose={() => setSpendTarget(null)}
        title={spendTarget ? `Log spending · ${spendTarget.category}` : 'Log spending'}
        description={
          spendTarget
            ? `${money(Math.max(0, spendTarget.amount - spendTarget.used))} left in this envelope before this spend.`
            : undefined
        }
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setSpendTarget(null)}>Cancel</Button>
            <Button variant="primary" type="submit" form="spend-form" icon={<ShoppingBag size={15} />}>
              Log spending
            </Button>
          </>
        }
      >
        <form id="spend-form" onSubmit={onSpend} noValidate>
          <Field label={`Amount spent (${settings.currency})`} htmlFor="spend-amount" error={spendError ?? undefined} required>
            <Input
              id="spend-amount"
              type="number"
              inputMode="decimal"
              min="0.01"
              step="0.01"
              placeholder="0"
              value={spendAmount}
              onChange={(event) => setSpendAmount(event.target.value)}
              data-autofocus
            />
          </Field>
        </form>
      </Modal>
    </div>
  );
}
