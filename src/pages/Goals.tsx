import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  CalendarClock,
  Check,
  Download,
  Flag,
  Pencil,
  Plus,
  Search,
  Target,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import type { Goal, GoalPriority } from '../types';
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
  ProgressBar,
  Select,
  Textarea,
} from '../components/ui';
import { GOAL_PRIORITIES } from '../lib/constants';
import { formatDate, isValidISODate, todayISO } from '../lib/dates';
import { goalPace, goalProgress } from '../lib/calc';
import { uid } from '../lib/format';
import { goalsCsv } from '../lib/csv';
import { csvErrorMessage, exportCsv } from '../lib/exports';

type StatusFilter = 'all' | 'active' | 'completed';

interface GoalForm {
  name: string;
  target: string;
  saved: string;
  targetDate: string;
  priority: GoalPriority;
  note: string;
}

const emptyForm = (): GoalForm => ({
  name: '',
  target: '',
  saved: '',
  targetDate: '',
  priority: 'medium',
  note: '',
});

const PRIORITY_TONE: Record<GoalPriority, 'danger' | 'info' | 'neutral'> = {
  high: 'danger',
  medium: 'info',
  low: 'neutral',
};

export function GoalsPage({ section }: { section?: string }) {
  const { state, update, toast, confirm } = useBloom();
  const { money, settings } = useFormat();
  const navigate = useNavigate();
  const locale = state.settings.locale;
  const today = todayISO();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [priorityFilter, setPriorityFilter] = useState<'all' | GoalPriority>('all');

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<GoalForm>(emptyForm);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const [savingGoal, setSavingGoal] = useState<Goal | null>(null);
  const [savingAmount, setSavingAmount] = useState('');
  const [savingError, setSavingError] = useState<string | null>(null);

  const openCreate = () => {
    setEditingId(null);
    setForm(emptyForm());
    setErrors({});
    setFormOpen(true);
  };

  useEffect(() => {
    if (section === 'new') {
      openCreate();
      navigate('goals');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section]);

  const openEdit = (goal: Goal) => {
    setEditingId(goal.id);
    setForm({
      name: goal.name,
      target: String(goal.target),
      saved: String(goal.saved),
      targetDate: goal.targetDate ?? '',
      priority: goal.priority ?? 'medium',
      note: goal.note ?? '',
    });
    setErrors({});
    setFormOpen(true);
  };

  const closeForm = () => {
    setFormOpen(false);
    setEditingId(null);
  };

  const totals = useMemo(() => {
    let target = 0;
    let saved = 0;
    let completed = 0;
    for (const goal of state.goals) {
      target += Math.max(0, goal.target);
      saved += Math.max(0, goal.saved);
      if (goalProgress(goal).complete) completed += 1;
    }
    return { target, saved, remaining: Math.max(0, target - saved), completed, progress: target > 0 ? saved / target : 0 };
  }, [state.goals]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    const weight: Record<GoalPriority, number> = { high: 0, medium: 1, low: 2 };
    return state.goals
      .filter((goal) => {
        const complete = goalProgress(goal).complete;
        if (statusFilter === 'active' && complete) return false;
        if (statusFilter === 'completed' && !complete) return false;
        if (priorityFilter !== 'all' && (goal.priority ?? 'medium') !== priorityFilter) return false;
        if (query && !`${goal.name} ${goal.note ?? ''}`.toLowerCase().includes(query)) return false;
        return true;
      })
      .sort((a, b) => {
        const aDone = goalProgress(a).complete ? 1 : 0;
        const bDone = goalProgress(b).complete ? 1 : 0;
        return (
          aDone - bDone ||
          weight[a.priority ?? 'medium'] - weight[b.priority ?? 'medium'] ||
          (a.targetDate ?? '9999').localeCompare(b.targetDate ?? '9999') ||
          a.name.localeCompare(b.name)
        );
      });
  }, [state.goals, search, statusFilter, priorityFilter]);

  const hasFilters = search.trim() !== '' || statusFilter !== 'all' || priorityFilter !== 'all';

  const clearFilters = () => {
    setSearch('');
    setStatusFilter('all');
    setPriorityFilter('all');
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    const name = form.name.trim();
    const target = Number(form.target);
    const saved = form.saved.trim() === '' ? 0 : Number(form.saved);
    if (!name) next.name = 'Name your goal, e.g. Emergency laptop fund.';
    if (!form.target.trim() || !Number.isFinite(target) || target <= 0) next.target = 'Enter a target above zero.';
    if (!Number.isFinite(saved) || saved < 0) next.saved = 'Saved amount cannot be negative.';
    if (form.targetDate && !isValidISODate(form.targetDate)) next.targetDate = 'Choose a valid target date or leave it blank.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    const cleanTarget = Math.round(target * 100) / 100;
    const cleanSaved = Math.round(saved * 100) / 100;
    const targetDate = form.targetDate || null;
    const note = form.note.trim() || undefined;

    if (editingId) {
      update((current) => ({
        ...current,
        goals: current.goals.map((goal) =>
          goal.id === editingId
            ? { ...goal, name, target: cleanTarget, saved: cleanSaved, targetDate, priority: form.priority, note, isDemo: false }
            : goal,
        ),
      }));
      toast('Goal updated.');
    } else {
      const record: Goal = {
        id: uid('goal'),
        name,
        target: cleanTarget,
        saved: cleanSaved,
        targetDate,
        priority: form.priority,
        note,
      };
      update((current) => ({ ...current, goals: [...current.goals, record] }));
      toast(`Goal “${name}” created.`);
    }
    closeForm();
  };

  const openSaving = (goal: Goal) => {
    setSavingGoal(goal);
    setSavingAmount('');
    setSavingError(null);
  };

  const onAddSaving = (event: FormEvent) => {
    event.preventDefault();
    if (!savingGoal) return;
    const amount = Number(savingAmount);
    if (!savingAmount.trim() || !Number.isFinite(amount) || amount <= 0) {
      setSavingError('Enter an amount above zero.');
      return;
    }
    const nextSaved = Math.round((savingGoal.saved + amount) * 100) / 100;
    update((current) => ({
      ...current,
      goals: current.goals.map((goal) =>
        goal.id === savingGoal.id ? { ...goal, saved: nextSaved, isDemo: false } : goal,
      ),
    }));
    const complete = nextSaved >= savingGoal.target;
    toast(
      complete
        ? `🎉 ${savingGoal.name} is fully funded!`
        : `Added ${money(amount)} to ${savingGoal.name}. ${money(Math.max(0, savingGoal.target - nextSaved))} to go.`,
      'success',
    );
    setSavingGoal(null);
  };

  const onDelete = async (goal: Goal) => {
    const ok = await confirm({
      title: 'Delete this goal?',
      message: (
        <>
          <strong>{goal.name}</strong> and its {money(goal.saved)} saved progress will be removed from your plan. This can’t
          be undone.
        </>
      ),
      confirmLabel: 'Delete goal',
      tone: 'danger',
    });
    if (!ok) return;
    update((current) => ({ ...current, goals: current.goals.filter((item) => item.id !== goal.id) }));
    toast('Goal deleted.', 'info');
  };

  const onExport = () => {
    if (filtered.length === 0) {
      toast('No goals to export with these filters.', 'info');
      return;
    }
    const ok = exportCsv('goals', goalsCsv({ ...state, goals: filtered }));
    toast(ok ? `Exported ${filtered.length} goal${filtered.length === 1 ? '' : 's'} to CSV.` : csvErrorMessage(), ok ? 'success' : 'error');
    void navigate;
  };

  return (
    <div className="page">
      <PageHeader
        title="Savings Goals"
        description="Small, consistent steps make big goals possible."
        actions={
          <>
            <Button variant="secondary" icon={<Download size={16} />} onClick={onExport}>
              Export CSV
            </Button>
            <Button variant="primary" icon={<Plus size={17} />} onClick={openCreate}>
              Add goal
            </Button>
          </>
        }
      />

      <div className="stat-grid stat-grid-4">
        <div className="mini-stat mini-stat-primary">
          <span className="mini-stat-label"><Target size={15} aria-hidden="true" /> Total target</span>
          <strong>{money(totals.target)}</strong>
          <span className="mini-stat-hint">{state.goals.length} goal{state.goals.length === 1 ? '' : 's'}</span>
        </div>
        <div className="mini-stat mini-stat-success">
          <span className="mini-stat-label"><TrendingUp size={15} aria-hidden="true" /> Saved so far</span>
          <strong>{money(totals.saved)}</strong>
          <span className="mini-stat-hint">{Math.round(totals.progress * 100)}% of all targets</span>
        </div>
        <div className="mini-stat mini-stat-warning">
          <span className="mini-stat-label">Still to save</span>
          <strong>{money(totals.remaining)}</strong>
          <span className="mini-stat-hint">Across active goals</span>
        </div>
        <div className="mini-stat mini-stat-info">
          <span className="mini-stat-label"><Check size={15} aria-hidden="true" /> Completed</span>
          <strong>{totals.completed}</strong>
          <span className="mini-stat-hint">{totals.completed > 0 ? 'Goals fully funded — well done!' : 'Goals appear here when fully funded'}</span>
        </div>
      </div>

      <Card className="toolbar-card">
        <div className="toolbar">
          <div className="input-with-icon toolbar-search">
            <Search size={16} aria-hidden="true" />
            <Input
              type="search"
              placeholder="Search goals or notes…"
              aria-label="Search goals"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          <Select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}
            className="toolbar-select"
          >
            <option value="all">All statuses</option>
            <option value="active">In progress</option>
            <option value="completed">Completed</option>
          </Select>
          <Select
            aria-label="Filter by priority"
            value={priorityFilter}
            onChange={(event) => setPriorityFilter(event.target.value as 'all' | GoalPriority)}
            className="toolbar-select"
          >
            <option value="all">All priorities</option>
            {GOAL_PRIORITIES.map((priority) => (
              <option key={priority.value} value={priority.value}>{priority.label}</option>
            ))}
          </Select>
          {hasFilters && (
            <Button variant="ghost" size="sm" onClick={clearFilters}>Clear filters</Button>
          )}
        </div>
      </Card>

      {state.goals.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Target size={24} />}
            title="No savings goals yet"
            description="Give your savings a name and a number — a trip, a laptop, a wedding, a rainy day. Bloom shows your progress and the monthly pace needed to get there."
            action={
              <Button variant="primary" icon={<Plus size={16} />} onClick={openCreate}>
                Add your first goal
              </Button>
            }
          />
        </Card>
      ) : filtered.length === 0 ? (
        <Card>
          <EmptyState
            compact
            icon={<Search size={22} />}
            title="No goals match these filters"
            description="Try a different search, status or priority."
            action={
              <Button variant="secondary" size="sm" onClick={clearFilters}>Clear filters</Button>
            }
          />
        </Card>
      ) : (
        <div className="goal-grid">
          {filtered.map((goal) => {
            const progress = goalProgress(goal);
            const pace = goalPace(goal, today);
            return (
              <Card key={goal.id} className={`goal-card ${progress.complete ? 'is-complete' : ''}`}>
                <div className="goal-card-head">
                  <div className="goal-card-title">
                    <span className="goal-card-icon" aria-hidden="true">
                      {progress.complete ? <Check size={18} /> : <Flag size={18} />}
                    </span>
                    <div>
                      <h3>{goal.name}</h3>
                      <div className="goal-card-badges">
                        <Badge tone={PRIORITY_TONE[goal.priority ?? 'medium']}>{(goal.priority ?? 'medium').replace(/^\w/, (c) => c.toUpperCase())} priority</Badge>
                        {progress.complete && <Badge tone="success" dot>Completed</Badge>}
                        {goal.isDemo && <Badge tone="neutral" className="sample-chip">Sample</Badge>}
                      </div>
                    </div>
                  </div>
                  <div className="row-actions">
                    <IconButton label={`Edit ${goal.name}`} size="sm" onClick={() => openEdit(goal)}>
                      <Pencil size={15} />
                    </IconButton>
                    <IconButton label={`Delete ${goal.name}`} size="sm" onClick={() => void onDelete(goal)}>
                      <Trash2 size={15} />
                    </IconButton>
                  </div>
                </div>

                {goal.note && <p className="goal-note">{goal.note}</p>}

                <div className="goal-amounts">
                  <strong>{money(goal.saved)}</strong>
                  <span>of {money(goal.target)}</span>
                  <span className="goal-pct">{Math.round(progress.progress * 100)}%</span>
                </div>
                <ProgressBar
                  value={progress.progress}
                  tone={progress.complete ? 'success' : 'primary'}
                  label={`${goal.name} progress`}
                  size="lg"
                />

                <div className="goal-meta">
                  <div>
                    <span className="goal-meta-label">{progress.complete ? 'Status' : 'Remaining'}</span>
                    <span className="goal-meta-value">{progress.complete ? 'Fully funded' : money(progress.remaining)}</span>
                  </div>
                  <div>
                    <span className="goal-meta-label">Target date</span>
                    <span className="goal-meta-value">{goal.targetDate ? formatDate(goal.targetDate, locale) : 'No deadline'}</span>
                  </div>
                  <div>
                    <span className="goal-meta-label">Monthly pace</span>
                    <span className="goal-meta-value">
                      {progress.complete
                        ? 'Done!'
                        : pace === null
                          ? 'Add a date to see'
                          : pace.pastDue
                            ? 'Deadline passed'
                            : `${money(pace.monthly)}/mo · ${pace.monthsLeft} mo`}
                    </span>
                  </div>
                </div>

                {pace?.pastDue && !progress.complete && (
                  <p className="goal-warning"><CalendarClock size={14} aria-hidden="true" /> The target date has passed — update it or keep going at your own pace.</p>
                )}

                {!progress.complete && (
                  <div className="goal-card-foot">
                    <Button variant="soft" size="sm" icon={<Plus size={15} />} onClick={() => openSaving(goal)}>
                      Add savings
                    </Button>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      <Modal
        open={formOpen}
        onClose={closeForm}
        title={editingId ? 'Edit goal' : 'Add savings goal'}
        description={editingId ? 'Adjust the target, deadline or what you’ve saved so far.' : 'Give your goal a name, a target and (optionally) a deadline.'}
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={closeForm}>Cancel</Button>
            <Button variant="primary" type="submit" form="goal-form">
              {editingId ? 'Save changes' : 'Add goal'}
            </Button>
          </>
        }
      >
        <form id="goal-form" onSubmit={onSubmit} noValidate>
          <FormGrid cols={2}>
            <Field label="Goal name" htmlFor="goal-name" error={errors.name} required className="span-2">
              <Input
                id="goal-name"
                placeholder="e.g. Japan trip, New laptop, Home down payment"
                value={form.name}
                maxLength={60}
                onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
                data-autofocus
              />
            </Field>
            <Field label={`Target amount (${settings.currency})`} htmlFor="goal-target" error={errors.target} required>
              <Input
                id="goal-target"
                type="number"
                inputMode="decimal"
                min="0.01"
                step="0.01"
                placeholder="0"
                value={form.target}
                onChange={(event) => setForm((current) => ({ ...current, target: event.target.value }))}
              />
            </Field>
            <Field label={`Saved so far (${settings.currency})`} htmlFor="goal-saved" error={errors.saved} hint="Leave blank if you’re starting from zero.">
              <Input
                id="goal-saved"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                placeholder="0"
                value={form.saved}
                onChange={(event) => setForm((current) => ({ ...current, saved: event.target.value }))}
              />
            </Field>
            <Field label="Target date" htmlFor="goal-date" error={errors.targetDate} optional hint="Used to estimate the monthly amount needed.">
              <Input
                id="goal-date"
                type="date"
                value={form.targetDate}
                onChange={(event) => setForm((current) => ({ ...current, targetDate: event.target.value }))}
              />
            </Field>
            <Field label="Priority" htmlFor="goal-priority" required>
              <Select
                id="goal-priority"
                value={form.priority}
                onChange={(event) => setForm((current) => ({ ...current, priority: event.target.value as GoalPriority }))}
              >
                {GOAL_PRIORITIES.map((priority) => (
                  <option key={priority.value} value={priority.value}>{priority.label}</option>
                ))}
              </Select>
            </Field>
            <Field label="Note" htmlFor="goal-note" optional className="span-2">
              <Textarea
                id="goal-note"
                rows={2}
                placeholder="Why this matters or how you plan to fund it"
                value={form.note}
                maxLength={200}
                onChange={(event) => setForm((current) => ({ ...current, note: event.target.value }))}
              />
            </Field>
          </FormGrid>
        </form>
      </Modal>

      <Modal
        open={savingGoal !== null}
        onClose={() => setSavingGoal(null)}
        title={savingGoal ? `Add savings · ${savingGoal.name}` : 'Add savings'}
        description={
          savingGoal
            ? `${money(Math.max(0, savingGoal.target - savingGoal.saved))} still needed to reach ${money(savingGoal.target)}.`
            : undefined
        }
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setSavingGoal(null)}>Cancel</Button>
            <Button variant="primary" type="submit" form="saving-form">Add to goal</Button>
          </>
        }
      >
        <form id="saving-form" onSubmit={onAddSaving} noValidate>
          <Field label={`Amount to add (${settings.currency})`} htmlFor="saving-amount" error={savingError ?? undefined} required>
            <Input
              id="saving-amount"
              type="number"
              inputMode="decimal"
              min="0.01"
              step="0.01"
              placeholder="0"
              value={savingAmount}
              onChange={(event) => setSavingAmount(event.target.value)}
              data-autofocus
            />
          </Field>
        </form>
      </Modal>
    </div>
  );
}
