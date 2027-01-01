import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  BellRing,
  Check,
  Download,
  Pencil,
  Plus,
  ReceiptText,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import type { Bill, BillFrequency } from '../types';
import { useBloom } from '../store/BloomProvider';
import { useFormat } from '../components/useFormat';
import { useNavigate } from '../lib/routing';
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
  Select,
  Textarea,
} from '../components/ui';
import { BILL_CATEGORIES, BILL_FREQUENCIES, LIMITS } from '../lib/constants';
import { advanceDueDate, billDueInfo, markBillPaidInList, sortBillsByDue, summarizeBills } from '../lib/calc';
import { formatDate, isValidISODate, todayISO } from '../lib/dates';
import { clamp, uid } from '../lib/format';
import { billsCsv } from '../lib/csv';
import { csvErrorMessage, exportCsv } from '../lib/exports';

type StatusFilter = 'all' | 'unpaid' | 'overdue' | 'today' | 'soon' | 'paid';

interface BillForm {
  name: string;
  categoryChoice: string;
  customCategory: string;
  amount: string;
  due: string;
  frequency: BillFrequency;
  reminderDays: string;
  notes: string;
}

const emptyForm = (): BillForm => ({
  name: '',
  categoryChoice: 'Electricity',
  customCategory: '',
  amount: '',
  due: todayISO(),
  frequency: 'monthly',
  reminderDays: '',
  notes: '',
});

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

export function BillsPage({ section }: { section?: string }) {
  const { state, update, toast, confirm } = useBloom();
  const { money, settings } = useFormat();
  const navigate = useNavigate();
  const locale = state.settings.locale;
  const today = todayISO();
  const leadDays = state.notificationSettings.leadDays;

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState('all');

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<BillForm>(emptyForm);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const openCreate = () => {
    setEditingId(null);
    setForm(emptyForm());
    setErrors({});
    setFormOpen(true);
  };

  useEffect(() => {
    if (section === 'new') {
      openCreate();
      navigate('bills');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section]);

  const openEdit = (bill: Bill) => {
    const known = (BILL_CATEGORIES as string[]).includes(bill.category);
    setEditingId(bill.id);
    setForm({
      name: bill.name,
      categoryChoice: known ? bill.category : 'Custom',
      customCategory: known ? '' : bill.category,
      amount: String(bill.amount),
      due: bill.due,
      frequency: bill.frequency,
      reminderDays: bill.reminderDays === null || bill.reminderDays === undefined ? '' : String(bill.reminderDays),
      notes: bill.notes ?? '',
    });
    setErrors({});
    setFormOpen(true);
  };

  const closeForm = () => {
    setFormOpen(false);
    setEditingId(null);
  };

  const summary = useMemo(() => summarizeBills(state.bills, leadDays, today), [state.bills, leadDays, today]);

  const categoriesInUse = useMemo(() => {
    const set = new Set<string>();
    for (const bill of state.bills) set.add(bill.category);
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [state.bills]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    const list = state.bills.filter((bill) => {
      const info = billDueInfo(bill, today);
      if (statusFilter === 'unpaid' && bill.status === 'paid') return false;
      if (statusFilter === 'paid' && bill.status !== 'paid') return false;
      if (statusFilter === 'overdue' && !(bill.status !== 'paid' && info.days < 0)) return false;
      if (statusFilter === 'today' && !(bill.status !== 'paid' && info.days === 0)) return false;
      if (statusFilter === 'soon' && !(bill.status !== 'paid' && info.days > 0 && info.days <= leadDays)) return false;
      if (categoryFilter !== 'all' && bill.category !== categoryFilter) return false;
      if (query) {
        const haystack = `${bill.name} ${bill.category} ${bill.notes ?? ''}`.toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    });
    return [...list].sort((a, b) => {
      if (a.status !== b.status) return a.status === 'paid' ? 1 : -1;
      return a.due.localeCompare(b.due) || a.name.localeCompare(b.name);
    });
  }, [state.bills, search, statusFilter, categoryFilter, leadDays, today]);

  const hasFilters = search.trim() !== '' || statusFilter !== 'all' || categoryFilter !== 'all';
  const clearFilters = () => {
    setSearch('');
    setStatusFilter('all');
    setCategoryFilter('all');
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    const name = form.name.trim();
    const amount = Number(form.amount);
    const custom = form.customCategory.trim();
    if (!name) next.name = 'Give this bill a name, e.g. Electricity bill.';
    if (form.categoryChoice === 'Custom' && !custom) next.customCategory = 'Name your custom category.';
    if (!form.amount.trim() || !Number.isFinite(amount) || amount <= 0) next.amount = 'Enter an amount above zero.';
    if (!isValidISODate(form.due)) next.due = 'Choose a valid due date.';
    let reminderDays: number | null = null;
    if (form.reminderDays.trim() !== '') {
      const parsed = Number(form.reminderDays);
      if (!Number.isFinite(parsed) || parsed < LIMITS.leadDays.min || parsed > LIMITS.leadDays.max) {
        next.reminderDays = `Enter between ${LIMITS.leadDays.min} and ${LIMITS.leadDays.max} days, or leave blank.`;
      } else {
        reminderDays = Math.round(parsed);
      }
    }
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    const category = form.categoryChoice === 'Custom' ? custom : form.categoryChoice;
    const cleanAmount = Math.round(clamp(amount, 0.01, LIMITS.amountMax) * 100) / 100;
    const notes = form.notes.trim() || undefined;

    if (editingId) {
      update((current) => ({
        ...current,
        bills: current.bills.map((bill) =>
          bill.id === editingId
            ? {
                ...bill,
                name,
                category,
                amount: cleanAmount,
                due: form.due,
                frequency: form.frequency,
                reminderDays,
                notes,
                isDemo: false,
              }
            : bill,
        ),
      }));
      toast('Bill updated.');
    } else {
      const record: Bill = {
        id: uid('bill'),
        name,
        category,
        amount: cleanAmount,
        due: form.due,
        frequency: form.frequency,
        status: 'unpaid',
        reminderDays,
        lastPaidDate: null,
        notes,
      };
      update((current) => ({ ...current, bills: [...current.bills, record] }));
      toast(`${name} added. Reminders start ${reminderDays ?? leadDays} day(s) before it’s due.`);
    }
    closeForm();
  };

  const onMarkPaid = (bill: Bill) => {
    const nextDue = bill.frequency === 'one-time' ? null : advanceDueDate(bill.due, bill.frequency, today);
    update((current) => ({ ...current, bills: markBillPaidInList(current.bills, bill.id, today) }));
    toast(
      nextDue
        ? `“${bill.name}” marked paid. Next due date: ${formatDate(nextDue, locale)}.`
        : `“${bill.name}” marked paid.`,
      'success',
    );
  };

  const onUndoPaid = (bill: Bill) => {
    update((current) => ({
      ...current,
      bills: current.bills.map((item) =>
        item.id === bill.id ? { ...item, status: 'unpaid', lastPaidDate: null, isDemo: false } : item,
      ),
    }));
    toast(`“${bill.name}” moved back to unpaid.`, 'info');
  };

  const onDelete = async (bill: Bill) => {
    const ok = await confirm({
      title: 'Delete this bill?',
      message: (
        <>
          <strong>{bill.name}</strong> ({money(bill.amount)}, due {formatDate(bill.due, locale)}) will be removed, along with
          its reminder schedule.
        </>
      ),
      confirmLabel: 'Delete bill',
      tone: 'danger',
    });
    if (!ok) return;
    update((current) => ({ ...current, bills: current.bills.filter((item) => item.id !== bill.id) }));
    toast('Bill deleted.', 'info');
  };

  const onExport = () => {
    if (filtered.length === 0) {
      toast('No bills to export with these filters.', 'info');
      return;
    }
    const ok = exportCsv('bills', billsCsv({ ...state, bills: filtered }));
    toast(ok ? `Exported ${filtered.length} bill${filtered.length === 1 ? '' : 's'} to CSV.` : csvErrorMessage(), ok ? 'success' : 'error');
  };

  const chips: { value: StatusFilter; label: string; count: number }[] = [
    { value: 'all', label: 'All', count: state.bills.length },
    { value: 'unpaid', label: 'Unpaid', count: summary.unpaidCount },
    { value: 'overdue', label: 'Overdue', count: summary.overdueCount },
    { value: 'today', label: 'Due today', count: summary.dueTodayCount },
    { value: 'soon', label: 'Next ' + leadDays + ' days', count: summary.dueSoonCount },
    { value: 'paid', label: 'Paid', count: summary.paidCount },
  ];

  const sortedForCount = sortBillsByDue(state.bills).length;

  return (
    <div className="page">
      <PageHeader
        title="Bills & Subscriptions"
        description="Stay ahead of due dates, subscriptions and recurring payments."
        actions={
          <>
            <Button variant="secondary" icon={<BellRing size={16} />} onClick={() => navigate('settings', 'notifications')}>
              Reminder settings
            </Button>
            <Button variant="secondary" icon={<Download size={16} />} onClick={onExport}>
              Export CSV
            </Button>
            <Button variant="primary" icon={<Plus size={17} />} onClick={openCreate}>
              Add bill
            </Button>
          </>
        }
      />

      <div className="stat-grid stat-grid-4">
        <div className="mini-stat mini-stat-warning">
          <span className="mini-stat-label">Due this month</span>
          <strong>{money(summary.dueThisMonthAmount)}</strong>
          <span className="mini-stat-hint">{summary.unpaidCount} unpaid bill{sortedForCount === 1 ? '' : 's'} · {money(summary.upcomingTotal)} total remaining</span>
        </div>
        <div className={`mini-stat ${summary.overdueCount > 0 ? 'mini-stat-danger' : 'mini-stat-success'}`}>
          <span className="mini-stat-label">Overdue</span>
          <strong>{summary.overdueCount > 0 ? money(summary.overdueAmount) : 'None'}</strong>
          <span className="mini-stat-hint">{summary.overdueCount > 0 ? `${summary.overdueCount} bill${summary.overdueCount === 1 ? '' : 's'} past due` : 'Nothing past its due date'}</span>
        </div>
        <div className="mini-stat mini-stat-info">
          <span className="mini-stat-label">Due soon</span>
          <strong>{summary.dueTodayCount + summary.dueSoonCount}</strong>
          <span className="mini-stat-hint">{summary.dueTodayCount} today · {summary.dueSoonCount} within {leadDays} day{leadDays === 1 ? '' : 's'}</span>
        </div>
        <div className="mini-stat mini-stat-primary">
          <span className="mini-stat-label">Paid</span>
          <strong>{summary.paidCount}</strong>
          <span className="mini-stat-hint">One-time bills marked as paid</span>
        </div>
      </div>

      <Card className="toolbar-card">
        <div className="chip-row" role="group" aria-label="Filter bills by status">
          {chips.map((chip) => (
            <button
              key={chip.value}
              type="button"
              className={`filter-chip ${statusFilter === chip.value ? 'is-active' : ''}`}
              aria-pressed={statusFilter === chip.value}
              onClick={() => setStatusFilter(chip.value)}
            >
              {chip.label}
              <span className="filter-chip-count">{chip.count}</span>
            </button>
          ))}
        </div>
        <div className="toolbar">
          <div className="input-with-icon toolbar-search">
            <Search size={16} aria-hidden="true" />
            <Input
              type="search"
              placeholder="Search bills, categories or notes…"
              aria-label="Search bills"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          <Select
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(event) => setCategoryFilter(event.target.value)}
            className="toolbar-select"
          >
            <option value="all">All categories</option>
            {categoriesInUse.map((category) => (
              <option key={category} value={category}>{category}</option>
            ))}
          </Select>
          {hasFilters && (
            <Button variant="ghost" size="sm" icon={<RotateCcw size={14} />} onClick={clearFilters}>
              Clear filters
            </Button>
          )}
        </div>
      </Card>

      <Card className="table-card">
        {state.bills.length === 0 ? (
          <EmptyState
            icon={<ReceiptText size={24} />}
            title="No bills or subscriptions yet"
            description="Add electricity, mobile, internet, rent, loan EMIs, insurance premiums or streaming subscriptions. Bloom will remind you before each due date."
            action={
              <Button variant="primary" icon={<Plus size={16} />} onClick={openCreate}>
                Add your first bill
              </Button>
            }
          />
        ) : filtered.length === 0 ? (
          <EmptyState
            compact
            icon={<Search size={22} />}
            title="No bills match these filters"
            description="Try a different status, category or search term."
            action={
              <Button variant="secondary" size="sm" icon={<RotateCcw size={14} />} onClick={clearFilters}>
                Clear filters
              </Button>
            }
          />
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <caption className="sr-only">Bills with due dates, amounts and reminder settings</caption>
              <thead>
                <tr>
                  <th scope="col">Bill</th>
                  <th scope="col">Category</th>
                  <th scope="col">Due</th>
                  <th scope="col">Frequency</th>
                  <th scope="col">Reminder</th>
                  <th scope="col" className="num">Amount</th>
                  <th scope="col" className="actions-col"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((bill) => {
                  const info = billDueInfo(bill, today);
                  const paid = bill.status === 'paid';
                  const freq = BILL_FREQUENCIES.find((item) => item.value === bill.frequency)?.label ?? bill.frequency;
                  return (
                    <tr key={bill.id} className={paid ? 'row-muted' : undefined}>
                      <td data-label="Bill">
                        <div className="cell-title">
                          {bill.name}
                          {bill.isDemo && <Badge tone="neutral" className="sample-chip">Sample</Badge>}
                        </div>
                        {bill.notes && <div className="cell-sub">{bill.notes}</div>}
                      </td>
                      <td data-label="Category"><Badge tone="neutral">{bill.category}</Badge></td>
                      <td className="nowrap" data-label="Due">
                        <div className="due-cell">
                          <span>{formatDate(bill.due, locale)}</span>
                          <Badge tone={dueTone(info.tone)}>{info.label}</Badge>
                        </div>
                      </td>
                      <td data-label="Frequency">{freq}</td>
                      <td data-label="Reminder">
                        {bill.reminderDays === null || bill.reminderDays === undefined
                          ? `${leadDays} day${leadDays === 1 ? '' : 's'} before (default)`
                          : `${bill.reminderDays} day${bill.reminderDays === 1 ? '' : 's'} before`}
                      </td>
                      <td className={`num amount ${paid ? '' : 'amount-out'}`} data-label="Amount">{money(bill.amount)}</td>
                      <td className="row-actions">
                        {!paid && (
                          <button
                            type="button"
                            className="pay-btn"
                            onClick={() => onMarkPaid(bill)}
                            aria-label={`Mark ${bill.name} as paid`}
                            title="Mark as paid"
                          >
                            <Check size={14} aria-hidden="true" /> Mark paid
                          </button>
                        )}
                        {paid && bill.frequency === 'one-time' && (
                          <IconButton label={`Move ${bill.name} back to unpaid`} size="sm" onClick={() => onUndoPaid(bill)}>
                            <RotateCcw size={15} />
                          </IconButton>
                        )}
                        <IconButton label={`Edit ${bill.name}`} size="sm" onClick={() => openEdit(bill)}>
                          <Pencil size={15} />
                        </IconButton>
                        <IconButton label={`Delete ${bill.name}`} size="sm" onClick={() => void onDelete(bill)}>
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
        title={editingId ? 'Edit bill' : 'Add bill or subscription'}
        description={
          editingId
            ? 'Update the bill details or when reminders should begin.'
            : 'Add a due date and Bloom will remind you before it arrives.'
        }
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={closeForm}>Cancel</Button>
            <Button variant="primary" type="submit" form="bill-form">
              {editingId ? 'Save changes' : 'Add bill'}
            </Button>
          </>
        }
      >
        <form id="bill-form" onSubmit={onSubmit} noValidate>
          <FormGrid cols={2}>
            <Field label="Bill name" htmlFor="bill-name" error={errors.name} required className="span-2">
              <Input
                id="bill-name"
                placeholder="e.g. Electricity bill, Netflix, Home loan EMI"
                value={form.name}
                maxLength={70}
                onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
                data-autofocus
              />
            </Field>
            <Field label="Category" htmlFor="bill-category" required>
              <Select
                id="bill-category"
                value={form.categoryChoice}
                onChange={(event) => setForm((current) => ({ ...current, categoryChoice: event.target.value }))}
              >
                {BILL_CATEGORIES.map((category) => (
                  <option key={category} value={category}>{category}</option>
                ))}
              </Select>
            </Field>
            {form.categoryChoice === 'Custom' ? (
              <Field label="Custom category name" htmlFor="bill-custom" error={errors.customCategory} required>
                <Input
                  id="bill-custom"
                  placeholder="e.g. Society maintenance"
                  value={form.customCategory}
                  maxLength={40}
                  onChange={(event) => setForm((current) => ({ ...current, customCategory: event.target.value }))}
                />
              </Field>
            ) : (
              <Field label={`Amount (${settings.currency})`} htmlFor="bill-amount" error={errors.amount} required>
                <Input
                  id="bill-amount"
                  type="number"
                  inputMode="decimal"
                  min="0.01"
                  step="0.01"
                  placeholder="0"
                  value={form.amount}
                  onChange={(event) => setForm((current) => ({ ...current, amount: event.target.value }))}
                />
              </Field>
            )}
            {form.categoryChoice === 'Custom' && (
              <Field label={`Amount (${settings.currency})`} htmlFor="bill-amount" error={errors.amount} required>
                <Input
                  id="bill-amount"
                  type="number"
                  inputMode="decimal"
                  min="0.01"
                  step="0.01"
                  placeholder="0"
                  value={form.amount}
                  onChange={(event) => setForm((current) => ({ ...current, amount: event.target.value }))}
                />
              </Field>
            )}
            <Field label="Next due date" htmlFor="bill-due" error={errors.due} required>
              <Input
                id="bill-due"
                type="date"
                value={form.due}
                onChange={(event) => setForm((current) => ({ ...current, due: event.target.value }))}
              />
            </Field>
            <Field label="Frequency" htmlFor="bill-frequency" required hint={BILL_FREQUENCIES.find((f) => f.value === form.frequency)?.hint}>
              <Select
                id="bill-frequency"
                value={form.frequency}
                onChange={(event) => setForm((current) => ({ ...current, frequency: event.target.value as BillFrequency }))}
              >
                {BILL_FREQUENCIES.map((frequency) => (
                  <option key={frequency.value} value={frequency.value}>{frequency.label}</option>
                ))}
              </Select>
            </Field>
            <Field
              label="Remind me before"
              htmlFor="bill-reminder"
              error={errors.reminderDays}
              optional
              hint={`Days before the due date (0–${LIMITS.leadDays.max}). Leave blank to use your global lead time of ${leadDays} day${leadDays === 1 ? '' : 's'}.`}
            >
              <Input
                id="bill-reminder"
                type="number"
                inputMode="numeric"
                min={LIMITS.leadDays.min}
                max={LIMITS.leadDays.max}
                step="1"
                placeholder={`Default (${leadDays})`}
                value={form.reminderDays}
                onChange={(event) => setForm((current) => ({ ...current, reminderDays: event.target.value }))}
              />
            </Field>
            <Field label="Notes" htmlFor="bill-notes" optional className="span-2">
              <Textarea
                id="bill-notes"
                rows={2}
                placeholder="Account number, autopay details or anything useful"
                value={form.notes}
                maxLength={200}
                onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))}
              />
            </Field>
          </FormGrid>
          <p className="form-hint form-hint-block">
            Recurring bills advance automatically to the next cycle when you mark them paid. One-time bills are marked paid and
            stay in your history.
          </p>
        </form>
      </Modal>
    </div>
  );
}
