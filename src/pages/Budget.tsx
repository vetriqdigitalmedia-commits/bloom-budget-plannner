import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Copy,
  Download,
  Pencil,
  PieChart,
  Plus,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import type { Budget } from '../types';
import { useBloom } from '../store/BloomProvider';
import { useFormat } from '../components/useFormat';
import { useNavigate } from '../lib/routing';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  IconButton,
  Input,
  Modal,
  MonthNavigator,
  PageHeader,
  ProgressBar,
  SectionTitle,
  Select,
} from '../components/ui';
import { GroupedBarChart } from '../components/charts';
import { EXPENSE_CATEGORIES, LIMITS } from '../lib/constants';
import { addMonthsToMonth, currentMonthKey, monthLabel, shortMonthLabel, todayISO } from '../lib/dates';
import { clamp, uid } from '../lib/format';
import { budgetsCsv } from '../lib/csv';
import { csvErrorMessage, exportCsv } from '../lib/exports';
import { buildBudgetSummary, spendingByCategory } from '../lib/calc';

export function BudgetPage({ section }: { section?: string }) {
  const { state, update, toast, confirm } = useBloom();
  const { money, compact } = useFormat();
  const navigate = useNavigate();
  const locale = state.settings.locale;
  const today = todayISO();

  const [month, setMonth] = useState(() => currentMonthKey(today));
  const [search, setSearch] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [category, setCategory] = useState(EXPENSE_CATEGORIES[0]);
  const [limit, setLimit] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const summary = useMemo(() => buildBudgetSummary(state, month), [state, month]);
  const prevMonth = addMonthsToMonth(month, -1);
  const prevBudgets = useMemo(() => state.budgets.filter((budget) => budget.month === prevMonth), [state.budgets, prevMonth]);

  const rows = useMemo(() => {
    const query = search.trim().toLowerCase();
    return [...summary.rows]
      .filter((row) => !query || row.budget.category.toLowerCase().includes(query))
      .sort((a, b) => a.budget.category.localeCompare(b.budget.category));
  }, [summary.rows, search]);

  const unbudgeted = useMemo(() => {
    const budgeted = new Set(summary.rows.map((row) => row.budget.category));
    return spendingByCategory(state.transactions, month).filter((item) => !budgeted.has(item.category));
  }, [summary.rows, state.transactions, month]);

  const availableCategories = useMemo(() => {
    const usedElsewhere = new Set(
      state.budgets.filter((budget) => budget.month === month && budget.id !== editingId).map((budget) => budget.category),
    );
    const base = [...EXPENSE_CATEGORIES];
    for (const item of state.transactions) {
      if (item.type === 'expense' && !base.includes(item.category)) base.push(item.category);
    }
    return base.filter((item) => !usedElsewhere.has(item));
  }, [state.budgets, state.transactions, month, editingId]);

  const openCreate = (prefill?: string) => {
    setEditingId(null);
    const preferred = prefill && !state.budgets.some((b) => b.month === month && b.category === prefill)
      ? prefill
      : availableCategories[0] ?? EXPENSE_CATEGORIES[0];
    setCategory(preferred);
    setLimit('');
    setErrors({});
    setFormOpen(true);
  };

  useEffect(() => {
    if (section === 'new') {
      openCreate();
      navigate('budget');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section]);

  const openEdit = (budget: Budget) => {
    setEditingId(budget.id);
    setCategory(budget.category);
    setLimit(String(budget.limit));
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
    const value = Number(limit);
    if (!category) next.category = 'Choose a category.';
    if (!limit.trim() || !Number.isFinite(value) || value <= 0) next.limit = 'Enter a monthly limit above zero.';
    const duplicate = state.budgets.find(
      (budget) => budget.month === month && budget.category === category && budget.id !== editingId,
    );
    if (duplicate) next.category = `${category} already has a budget for ${monthLabel(month, locale)}. Edit that budget instead.`;
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    const safeLimit = clamp(value, 0.01, LIMITS.amountMax);
    if (editingId) {
      update((current) => ({
        ...current,
        budgets: current.budgets.map((budget) =>
          budget.id === editingId ? { ...budget, category, limit: Math.round(safeLimit * 100) / 100, isDemo: false } : budget,
        ),
      }));
      toast('Budget updated.');
    } else {
      const record: Budget = {
        id: uid('bdg'),
        month,
        category,
        limit: Math.round(safeLimit * 100) / 100,
      };
      update((current) => ({ ...current, budgets: [...current.budgets, record] }));
      toast(`${category} budget added for ${monthLabel(month, locale)}.`);
    }
    closeForm();
  };

  const onDelete = async (budget: Budget) => {
    const ok = await confirm({
      title: 'Delete this budget?',
      message: (
        <>
          The <strong>{budget.category}</strong> limit of {money(budget.limit)} for {monthLabel(budget.month, locale)} will be
          removed. Your transactions stay untouched.
        </>
      ),
      confirmLabel: 'Delete budget',
      tone: 'danger',
    });
    if (!ok) return;
    update((current) => ({ ...current, budgets: current.budgets.filter((item) => item.id !== budget.id) }));
    toast('Budget deleted.', 'info');
  };

  const onCopyPrevious = () => {
    const existing = new Set(state.budgets.filter((budget) => budget.month === month).map((budget) => budget.category));
    const toCopy = prevBudgets.filter((budget) => !existing.has(budget.category));
    if (toCopy.length === 0) {
      toast(`Every budget from ${monthLabel(prevMonth, locale)} is already in ${monthLabel(month, locale)}.`, 'info');
      return;
    }
    update((current) => ({
      ...current,
      budgets: [
        ...current.budgets,
        ...toCopy.map((budget) => ({ ...budget, id: uid('bdg'), month, isDemo: false })),
      ],
    }));
    toast(`Copied ${toCopy.length} budget${toCopy.length === 1 ? '' : 's'} from ${monthLabel(prevMonth, locale)}.`);
  };

  const onExport = () => {
    const monthBudgets = state.budgets.filter((budget) => budget.month === month);
    if (monthBudgets.length === 0) {
      toast('No budgets to export for this month.', 'info');
      return;
    }
    const ok = exportCsv(`budgets-${month}`, budgetsCsv({ ...state, budgets: monthBudgets }));
    toast(ok ? `Exported ${monthBudgets.length} budget${monthBudgets.length === 1 ? '' : 's'} to CSV.` : csvErrorMessage(), ok ? 'success' : 'error');
  };

  const chartData = summary.rows.map((row) => ({
    label: row.budget.category.length > 10 ? `${row.budget.category.slice(0, 9)}…` : row.budget.category,
    fullLabel: row.budget.category,
    values: { limit: row.budget.limit, spent: row.spent },
  }));

  const hasRows = summary.rows.length > 0;
  const remainingTone = summary.remaining < 0 ? 'danger' : 'primary';

  return (
    <div className="page">
      <PageHeader
        title="Monthly Budget"
        description="Give every category a limit and see what is left."
        actions={
          <>
            <Button variant="secondary" icon={<Download size={16} />} onClick={onExport}>
              Export CSV
            </Button>
            <Button variant="primary" icon={<Plus size={17} />} onClick={() => openCreate()}>
              Add budget
            </Button>
          </>
        }
      />

      <div className="month-bar">
        <div className="month-bar-left">
          <span className="month-bar-label">Budget month</span>
          <MonthNavigator value={month} onChange={setMonth} label="Budget month" />
        </div>
        <div className="month-bar-right">
          {month !== currentMonthKey(today) && (
            <Button variant="ghost" size="sm" onClick={() => setMonth(currentMonthKey(today))}>
              Jump to this month
            </Button>
          )}
          {prevBudgets.length > 0 && (
            <Button variant="secondary" size="sm" icon={<Copy size={15} />} onClick={onCopyPrevious}>
              Copy from {shortMonthLabel(prevMonth, locale)}
            </Button>
          )}
        </div>
      </div>

      <div className="stat-grid stat-grid-4">
        <div className="mini-stat mini-stat-primary">
          <span className="mini-stat-label">Planned</span>
          <strong>{money(summary.planned)}</strong>
          <span className="mini-stat-hint">{summary.rows.length} categories in {monthLabel(month, locale)}</span>
        </div>
        <div className="mini-stat mini-stat-warning">
          <span className="mini-stat-label">Spent in budgeted categories</span>
          <strong>{money(summary.spentInBudgeted)}</strong>
          <span className="mini-stat-hint">{summary.planned > 0 ? `${Math.round((summary.spentInBudgeted / summary.planned) * 100)}% of planned` : 'No limits set yet'}</span>
        </div>
        <div className={`mini-stat ${summary.remaining < 0 ? 'mini-stat-danger' : 'mini-stat-success'}`}>
          <span className="mini-stat-label">{summary.remaining < 0 ? 'Over budget' : 'Remaining'}</span>
          <strong>{money(Math.abs(summary.remaining))}</strong>
          <span className="mini-stat-hint">{summary.overCount > 0 ? `${summary.overCount} categor${summary.overCount === 1 ? 'y' : 'ies'} over limit` : 'All categories within limits'}</span>
        </div>
        <div className="mini-stat mini-stat-info">
          <span className="mini-stat-label">Unbudgeted spending</span>
          <strong>{money(summary.unbudgetedSpent)}</strong>
          <span className="mini-stat-hint">Total spent this month: {money(summary.totalSpent)}</span>
        </div>
      </div>

      {unbudgeted.length > 0 && (
        <Card className="unbudgeted-card">
          <div className="unbudgeted-head">
            <div>
              <h2><AlertTriangle size={16} aria-hidden="true" /> Spending without a budget</h2>
              <p>These categories had spending in {monthLabel(month, locale)} but no limit. Add a budget to plan for them.</p>
            </div>
          </div>
          <div className="unbudgeted-chips">
            {unbudgeted.slice(0, 8).map((item) => (
              <button
                key={item.category}
                type="button"
                className="unbudgeted-chip"
                onClick={() => openCreate(item.category)}
              >
                <Plus size={13} aria-hidden="true" />
                <span>{item.category}</span>
                <strong>{money(item.amount)}</strong>
              </button>
            ))}
          </div>
        </Card>
      )}

      {hasRows && (
        <Card className="chart-card">
          <SectionTitle
            title="Budget vs actual"
            subtitle={`How each category is tracking in ${monthLabel(month, locale)}`}
          />
          <GroupedBarChart
            ariaLabel={`Budget limits compared with spending for ${monthLabel(month, locale)}`}
            data={chartData}
            series={[
              { key: 'limit', label: 'Budget limit', color: 'var(--chart-3)' },
              { key: 'spent', label: 'Spent', color: 'var(--chart-2)' },
            ]}
            formatValue={(value) => money(value)}
            formatAxis={compact}
            height={280}
            emptyMessage="Add budgets to compare limits with actual spending."
          />
        </Card>
      )}

      <Card className="table-card">
        {!hasRows ? (
          <EmptyState
            icon={<PieChart size={24} />}
            title={`No budgets for ${monthLabel(month, locale)}`}
            description={
              prevBudgets.length > 0
                ? `You budgeted ${prevBudgets.length} categor${prevBudgets.length === 1 ? 'y' : 'ies'} last month. Copy them across as a head start.`
                : 'Pick a category, set a monthly limit and watch your spending stay on track.'
            }
            action={
              <div className="empty-actions">
                <Button variant="primary" icon={<Plus size={16} />} onClick={() => openCreate()}>
                  Add budget
                </Button>
                {prevBudgets.length > 0 && (
                  <Button variant="secondary" icon={<Copy size={15} />} onClick={onCopyPrevious}>
                    Copy from {shortMonthLabel(prevMonth, locale)}
                  </Button>
                )}
              </div>
            }
          />
        ) : (
          <>
            <div className="table-toolbar">
              <div className="input-with-icon toolbar-search">
                <Search size={16} aria-hidden="true" />
                <Input
                  type="search"
                  placeholder="Search categories…"
                  aria-label="Search budgets"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </div>
              <span className="table-count">{rows.length} of {summary.rows.length} categories</span>
            </div>
            {rows.length === 0 ? (
              <EmptyState
                compact
                icon={<Search size={22} />}
                title="No categories match"
                description="Try a different search term."
                action={
                  <Button variant="secondary" size="sm" icon={<RotateCcw size={14} />} onClick={() => setSearch('')}>
                    Clear search
                  </Button>
                }
              />
            ) : (
              <div className="table-scroll">
                <table className="data-table">
                  <caption className="sr-only">Monthly budgets with spending progress</caption>
                  <thead>
                    <tr>
                      <th scope="col">Category</th>
                      <th scope="col" className="num">Limit</th>
                      <th scope="col" className="num">Spent</th>
                      <th scope="col" className="num">Remaining</th>
                      <th scope="col" className="progress-col">Progress</th>
                      <th scope="col" className="actions-col"><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => {
                      const tone = row.over ? 'danger' : row.progress >= 0.85 ? 'warning' : 'primary';
                      return (
                        <tr key={row.budget.id}>
                          <td data-label="Category">
                            <div className="cell-title">
                              {row.budget.category}
                              {row.budget.isDemo && <Badge tone="neutral" className="sample-chip">Sample</Badge>}
                            </div>
                          </td>
                          <td className="num" data-label="Limit">{money(row.budget.limit)}</td>
                          <td className="num" data-label="Spent">{money(row.spent)}</td>
                          <td className={`num ${row.over ? 'amount-out' : ''}`} data-label="Remaining">
                            {row.over ? `−${money(Math.abs(row.remaining))}` : money(row.remaining)}
                          </td>
                          <td className="progress-col" data-label="Progress">
                            <div className="budget-progress">
                              <ProgressBar value={row.progress} tone={tone} label={`${row.budget.category} budget used`} size="sm" />
                              <span className={`budget-progress-label ${row.over ? 'is-over' : ''}`}>
                                {Math.round(row.progress * 100)}%{row.over ? ' · over' : ''}
                              </span>
                            </div>
                          </td>
                          <td className="row-actions">
                            <IconButton label={`Edit ${row.budget.category} budget`} size="sm" onClick={() => openEdit(row.budget)}>
                              <Pencil size={15} />
                            </IconButton>
                            <IconButton label={`Delete ${row.budget.category} budget`} size="sm" onClick={() => void onDelete(row.budget)}>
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
        title={editingId ? 'Edit budget' : `Add budget · ${monthLabel(month, locale)}`}
        description={
          editingId
            ? 'Update the category or monthly limit. Past months keep their own budgets.'
            : 'Set a monthly limit for one spending category.'
        }
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={closeForm}>Cancel</Button>
            <Button variant="primary" type="submit" form="budget-form">
              {editingId ? 'Save changes' : 'Add budget'}
            </Button>
          </>
        }
      >
        <form id="budget-form" onSubmit={onSubmit} noValidate className="stack-md">
          <Field label="Category" htmlFor="budget-category" error={errors.category} required hint={editingId ? 'Changing the category moves this limit within the same month.' : undefined}>
            <Select id="budget-category" value={category} onChange={(event) => setCategory(event.target.value)} data-autofocus>
              {!availableCategories.includes(category) && <option value={category}>{category}</option>}
              {availableCategories.map((item) => (
                <option key={item} value={item}>{item}</option>
              ))}
            </Select>
          </Field>
          <Field label="Monthly limit" htmlFor="budget-limit" error={errors.limit} required hint="Spending in this category is tracked against this limit for the selected month.">
            <Input
              id="budget-limit"
              type="number"
              inputMode="decimal"
              min="0.01"
              step="0.01"
              placeholder="e.g. 15000"
              value={limit}
              onChange={(event) => setLimit(event.target.value)}
            />
          </Field>
        </form>
      </Modal>
    </div>
  );
}
