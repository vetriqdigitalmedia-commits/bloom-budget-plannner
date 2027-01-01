import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowDownRight,
  ArrowLeftRight,
  ArrowUpRight,
  Download,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Wallet,
} from 'lucide-react';
import type { Transaction, TransactionType } from '../types';
import { useBloom } from '../store/BloomProvider';
import { useFormat } from '../components/useFormat';
import { useNavigate } from '../lib/routing';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  FormActions,
  FormGrid,
  IconButton,
  Input,
  Modal,
  PageHeader,
  SegmentedControl,
  Select,
  Textarea,
} from '../components/ui';
import { categoriesFor } from '../lib/constants';
import { isValidISODate, monthKeyOf, monthLabel, todayISO } from '../lib/dates';
import { uid } from '../lib/format';
import { transactionsCsv } from '../lib/csv';
import { csvErrorMessage, exportCsv } from '../lib/exports';
import { safeNumber } from '../lib/format';

type TypeFilter = 'all' | TransactionType;
type SortKey = 'date-desc' | 'date-asc' | 'amount-desc' | 'amount-asc';

interface FormState {
  title: string;
  type: TransactionType;
  amount: string;
  date: string;
  category: string;
  note: string;
}

const emptyForm = (): FormState => ({
  title: '',
  type: 'expense',
  amount: '',
  date: todayISO(),
  category: categoriesFor('expense')[0],
  note: '',
});

export function TransactionsPage({ section }: { section?: string }) {
  const { state, update, toast, confirm } = useBloom();
  const { money, settings } = useFormat();
  const navigate = useNavigate();
  const locale = state.settings.locale;
  const today = todayISO();

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [monthFilter, setMonthFilter] = useState('all');
  const [sort, setSort] = useState<SortKey>('date-desc');

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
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
      navigate('transactions');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section]);

  const openEdit = (item: Transaction) => {
    setEditingId(item.id);
    setForm({
      title: item.title,
      type: item.type,
      amount: String(item.amount),
      date: item.date,
      category: item.category,
      note: item.note ?? '',
    });
    setErrors({});
    setFormOpen(true);
  };

  const closeForm = () => {
    setFormOpen(false);
    setEditingId(null);
  };

  const months = useMemo(() => {
    const set = new Set<string>(state.transactions.map((item) => monthKeyOf(item.date)));
    set.add(monthKeyOf(today));
    return [...set].sort((a, b) => b.localeCompare(a));
  }, [state.transactions, today]);

  const allCategories = useMemo(() => {
    const set = new Set<string>();
    for (const item of state.transactions) set.add(item.category);
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [state.transactions]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    const list = state.transactions.filter((item) => {
      if (typeFilter !== 'all' && item.type !== typeFilter) return false;
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (monthFilter !== 'all' && monthKeyOf(item.date) !== monthFilter) return false;
      if (query) {
        const haystack = `${item.title} ${item.category} ${item.note ?? ''}`.toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    });
    return list.sort((a, b) => {
      if (sort === 'date-desc') return b.date.localeCompare(a.date) || b.id.localeCompare(a.id);
      if (sort === 'date-asc') return a.date.localeCompare(b.date) || a.id.localeCompare(b.id);
      if (sort === 'amount-desc') return b.amount - a.amount;
      return a.amount - b.amount;
    });
  }, [state.transactions, search, typeFilter, categoryFilter, monthFilter, sort]);

  const summary = useMemo(() => {
    let income = 0;
    let expenses = 0;
    for (const item of filtered) {
      if (item.type === 'income') income += item.amount;
      else expenses += item.amount;
    }
    return { income, expenses, net: income - expenses, count: filtered.length };
  }, [filtered]);

  const hasFilters = search.trim() !== '' || typeFilter !== 'all' || categoryFilter !== 'all' || monthFilter !== 'all';

  const clearFilters = () => {
    setSearch('');
    setTypeFilter('all');
    setCategoryFilter('all');
    setMonthFilter('all');
  };

  const onTypeChange = (next: TypeFilter) => {
    setTypeFilter(next);
    if (categoryFilter !== 'all' && next !== 'all') {
      const allowed = new Set([...categoriesFor(next), ...allCategories]);
      if (!allowed.has(categoryFilter)) setCategoryFilter('all');
    }
  };

  const categoryChoices = useMemo(() => {
    const base = categoriesFor(form.type);
    const extras = state.transactions
      .filter((item) => item.type === form.type)
      .map((item) => item.category)
      .filter((category) => !base.includes(category));
    return [...base, ...Array.from(new Set(extras))];
  }, [form.type, state.transactions]);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    const title = form.title.trim();
    const amount = Number(form.amount);
    if (!title) next.title = 'Give this transaction a short description.';
    if (!form.amount.trim() || !Number.isFinite(amount) || amount <= 0) next.amount = 'Enter an amount greater than zero.';
    if (!isValidISODate(form.date)) next.date = 'Choose a valid date.';
    if (!form.category) next.category = 'Choose a category.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    if (editingId) {
      update((current) => ({
        ...current,
        transactions: current.transactions.map((item) =>
          item.id === editingId
            ? {
                ...item,
                title,
                type: form.type,
                amount: Math.round(amount * 100) / 100,
                date: form.date,
                category: form.category,
                note: form.note.trim() || undefined,
                isDemo: false,
              }
            : item,
        ),
      }));
      toast('Transaction updated.');
    } else {
      const record: Transaction = {
        id: uid('tx'),
        title,
        type: form.type,
        amount: Math.round(amount * 100) / 100,
        date: form.date,
        category: form.category,
        note: form.note.trim() || undefined,
      };
      update((current) => ({ ...current, transactions: [record, ...current.transactions] }));
      toast('Transaction added.');
    }
    closeForm();
  };

  const onDelete = async (item: Transaction) => {
    const ok = await confirm({
      title: 'Delete this transaction?',
      message: (
        <>
          <strong>{item.title}</strong> ({money(item.amount)}) from {item.date} will be removed. This can’t be undone.
        </>
      ),
      confirmLabel: 'Delete transaction',
      tone: 'danger',
    });
    if (!ok) return;
    update((current) => ({ ...current, transactions: current.transactions.filter((tx) => tx.id !== item.id) }));
    toast('Transaction deleted.', 'info');
  };

  const onExport = () => {
    if (filtered.length === 0) {
      toast('There are no transactions to export with these filters.', 'info');
      return;
    }
    const ok = exportCsv('transactions', transactionsCsv(filtered));
    toast(ok ? `Exported ${filtered.length} transaction${filtered.length === 1 ? '' : 's'} to CSV.` : csvErrorMessage(), ok ? 'success' : 'error');
  };

  return (
    <div className="page">
      <PageHeader
        title="Transactions"
        description="Every income and expense, organised in one place."
        actions={
          <>
            <Button variant="secondary" icon={<Download size={16} />} onClick={onExport}>
              Export CSV
            </Button>
            <Button variant="primary" icon={<Plus size={17} />} onClick={openCreate}>
              Add transaction
            </Button>
          </>
        }
      />

      <div className="stat-grid stat-grid-4">
        <div className="mini-stat mini-stat-success">
          <span className="mini-stat-label"><ArrowUpRight size={15} aria-hidden="true" /> Income</span>
          <strong>{money(summary.income)}</strong>
          <span className="mini-stat-hint">{filtered.filter((item) => item.type === 'income').length} entries</span>
        </div>
        <div className="mini-stat mini-stat-warning">
          <span className="mini-stat-label"><ArrowDownRight size={15} aria-hidden="true" /> Expenses</span>
          <strong>{money(summary.expenses)}</strong>
          <span className="mini-stat-hint">{filtered.filter((item) => item.type === 'expense').length} entries</span>
        </div>
        <div className={`mini-stat ${summary.net >= 0 ? 'mini-stat-info' : 'mini-stat-danger'}`}>
          <span className="mini-stat-label"><Wallet size={15} aria-hidden="true" /> Net</span>
          <strong>{summary.net >= 0 ? '+' : '−'}{money(Math.abs(summary.net))}</strong>
          <span className="mini-stat-hint">Income minus expenses</span>
        </div>
        <div className="mini-stat mini-stat-primary">
          <span className="mini-stat-label"><ArrowLeftRight size={15} aria-hidden="true" /> Showing</span>
          <strong>{summary.count}</strong>
          <span className="mini-stat-hint">of {state.transactions.length} transactions</span>
        </div>
      </div>

      <Card className="toolbar-card">
        <div className="toolbar">
          <div className="input-with-icon toolbar-search">
            <Search size={16} aria-hidden="true" />
            <Input
              type="search"
              placeholder="Search description, category or note…"
              aria-label="Search transactions"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          <SegmentedControl<TypeFilter>
            ariaLabel="Filter by type"
            value={typeFilter}
            onChange={onTypeChange}
            options={[
              { value: 'all', label: 'All' },
              { value: 'income', label: 'Income' },
              { value: 'expense', label: 'Expense' },
            ]}
          />
          <Select aria-label="Filter by category" value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)} className="toolbar-select">
            <option value="all">All categories</option>
            {allCategories.map((category) => (
              <option key={category} value={category}>{category}</option>
            ))}
          </Select>
          <Select aria-label="Filter by month" value={monthFilter} onChange={(event) => setMonthFilter(event.target.value)} className="toolbar-select">
            <option value="all">All months</option>
            {months.map((month) => (
              <option key={month} value={month}>{monthLabel(month, locale)}</option>
            ))}
          </Select>
          <Select aria-label="Sort transactions" value={sort} onChange={(event) => setSort(event.target.value as SortKey)} className="toolbar-select">
            <option value="date-desc">Newest first</option>
            <option value="date-asc">Oldest first</option>
            <option value="amount-desc">Highest amount</option>
            <option value="amount-asc">Lowest amount</option>
          </Select>
          {hasFilters && (
            <Button variant="ghost" size="sm" icon={<RotateCcw size={14} />} onClick={clearFilters}>
              Clear filters
            </Button>
          )}
        </div>
      </Card>

      <Card className="table-card">
        {state.transactions.length === 0 ? (
          <EmptyState
            icon={<ArrowLeftRight size={24} />}
            title="No transactions yet"
            description="Record your salary, rent, groceries or that evening chai — every entry sharpens your picture."
            action={
              <Button variant="primary" icon={<Plus size={16} />} onClick={openCreate}>
                Add your first transaction
              </Button>
            }
          />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<Search size={24} />}
            title="No transactions match these filters"
            description="Try a different search, month or category."
            action={
              <Button variant="secondary" icon={<RotateCcw size={15} />} onClick={clearFilters}>
                Clear filters
              </Button>
            }
          />
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <caption className="sr-only">Transactions, filtered and sorted as selected</caption>
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Description</th>
                  <th scope="col">Category</th>
                  <th scope="col">Type</th>
                  <th scope="col" className="num">Amount</th>
                  <th scope="col" className="actions-col"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((item) => (
                  <tr key={item.id}>
                    <td className="nowrap" data-label="Date">{item.date}</td>
                    <td data-label="Description">
                      <div className="cell-title">
                        {item.title}
                        {item.isDemo && <Badge tone="neutral" className="sample-chip">Sample</Badge>}
                      </div>
                      {item.note && <div className="cell-sub">{item.note}</div>}
                    </td>
                    <td data-label="Category"><Badge tone="neutral">{item.category}</Badge></td>
                    <td data-label="Type">
                      <Badge tone={item.type === 'income' ? 'success' : 'warning'} dot>
                        {item.type === 'income' ? 'Income' : 'Expense'}
                      </Badge>
                    </td>
                    <td className={`num amount ${item.type === 'income' ? 'amount-in' : 'amount-out'}`} data-label="Amount">
                      {item.type === 'income' ? '+' : '−'}{money(item.amount)}
                    </td>
                    <td className="row-actions">
                      <IconButton label={`Edit ${item.title}`} size="sm" onClick={() => openEdit(item)}>
                        <Pencil size={15} />
                      </IconButton>
                      <IconButton label={`Delete ${item.title}`} size="sm" onClick={() => void onDelete(item)}>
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

      <Modal
        open={formOpen}
        onClose={closeForm}
        title={editingId ? 'Edit transaction' : 'Add transaction'}
        description={editingId ? 'Changes are saved to your workspace straight away.' : 'Log money coming in or going out.'}
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={closeForm}>Cancel</Button>
            <Button variant="primary" type="submit" form="transaction-form">
              {editingId ? 'Save changes' : 'Add transaction'}
            </Button>
          </>
        }
      >
        <form id="transaction-form" onSubmit={onSubmit} noValidate>
          <FormGrid cols={2}>
            <Field label="Type" htmlFor="tx-type" className="span-2">
              <SegmentedControl<TransactionType>
                ariaLabel="Transaction type"
                fullWidth
                value={form.type}
                onChange={(next) => {
                  const options = categoriesFor(next);
                  setForm((current) => ({
                    ...current,
                    type: next,
                    // Keep the category only when it also belongs to the new
                    // type (e.g. "Other"); otherwise start from that type's
                    // first category instead of leaving an expense category on
                    // an income entry or vice versa.
                    category: options.includes(current.category) ? current.category : options[0],
                  }));
                }}
                options={[
                  { value: 'expense', label: 'Expense' },
                  { value: 'income', label: 'Income' },
                ]}
              />
            </Field>
            <Field label="Description" htmlFor="tx-title" error={errors.title} required className="span-2">
              <Input
                id="tx-title"
                value={form.title}
                placeholder={form.type === 'income' ? 'e.g. October salary' : 'e.g. Weekly groceries'}
                onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))}
                maxLength={80}
                data-autofocus
              />
            </Field>
            <Field label={`Amount (${settings.currency})`} htmlFor="tx-amount" error={errors.amount} required>
              <Input
                id="tx-amount"
                type="number"
                inputMode="decimal"
                min="0.01"
                step="0.01"
                placeholder="0"
                value={form.amount}
                onChange={(event) => setForm((current) => ({ ...current, amount: event.target.value }))}
              />
            </Field>
            <Field label="Date" htmlFor="tx-date" error={errors.date} required>
              <Input
                id="tx-date"
                type="date"
                max="9999-12-31"
                value={form.date}
                onChange={(event) => setForm((current) => ({ ...current, date: event.target.value }))}
              />
            </Field>
            <Field label="Category" htmlFor="tx-category" error={errors.category} required className="span-2">
              <Select
                id="tx-category"
                value={form.category}
                onChange={(event) => setForm((current) => ({ ...current, category: event.target.value }))}
              >
                {!categoryChoices.includes(form.category) && <option value={form.category}>{form.category}</option>}
                {categoryChoices.map((category) => (
                  <option key={category} value={category}>{category}</option>
                ))}
              </Select>
            </Field>
            <Field label="Note" htmlFor="tx-note" optional className="span-2">
              <Textarea
                id="tx-note"
                rows={2}
                placeholder="Anything worth remembering about this entry"
                value={form.note}
                onChange={(event) => setForm((current) => ({ ...current, note: event.target.value }))}
                maxLength={200}
              />
            </Field>
          </FormGrid>
          <FormActions>
            <span className="form-hint">Amounts are stored in {settings.currency}. Dates use your local calendar.</span>
          </FormActions>
        </form>
      </Modal>
    </div>
  );
}
