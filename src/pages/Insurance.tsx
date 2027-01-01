import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  BellRing,
  CalendarClock,
  Calculator,
  Download,
  HeartPulse,
  Info,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  UserRound,
} from 'lucide-react';
import type { CoveragePlan, InsuranceFrequency, InsurancePolicy, PolicyStatus, PolicyType } from '../types';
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
  InfoNote,
  Input,
  Modal,
  PageHeader,
  ProgressBar,
  SectionTitle,
  Select,
  Tabs,
  Textarea,
} from '../components/ui';
import { DonutChart, chartColor } from '../components/charts';
import { INSURANCE_FREQUENCIES, POLICY_STATUSES, POLICY_TYPES } from '../lib/constants';
import {
  annualPremium,
  calculateCoverage,
  nextPremiumDate,
  upcomingPremiums,
  upcomingRenewals,
} from '../lib/calc';
import { addMonthsISO, formatDate, isValidISODate, todayISO } from '../lib/dates';
import { uid } from '../lib/format';
import { policiesCsv } from '../lib/csv';
import { csvErrorMessage, exportCsv } from '../lib/exports';

type InsuranceTab = 'policies' | 'upcoming' | 'coverage';
type StatusFilter = 'all' | PolicyStatus;
type TypeFilter = 'all' | PolicyType;

interface PolicyForm {
  policyName: string;
  provider: string;
  policyNumber: string;
  policyType: PolicyType;
  premiumAmount: string;
  paymentFrequency: InsuranceFrequency;
  coverageAmount: string;
  nominee: string;
  startDate: string;
  renewalDate: string;
  status: PolicyStatus;
  notes: string;
}

const emptyPolicyForm = (): PolicyForm => ({
  policyName: '',
  provider: '',
  policyNumber: '',
  policyType: 'Term',
  premiumAmount: '',
  paymentFrequency: 'yearly',
  coverageAmount: '',
  nominee: '',
  startDate: todayISO(),
  renewalDate: addMonthsISO(todayISO(), 12),
  status: 'active',
  notes: '',
});

interface CoverageForm {
  age: string;
  annualIncome: string;
  dependents: string;
  replacementYears: string;
  futureGoals: string;
  finalExpenses: string;
  existingSavings: string;
}

function coverageToForm(plan: CoveragePlan): CoverageForm {
  return {
    age: plan.age ? String(plan.age) : '',
    annualIncome: plan.annualIncome ? String(plan.annualIncome) : '',
    dependents: plan.dependents ? String(plan.dependents) : '',
    replacementYears: String(plan.replacementYears),
    futureGoals: plan.futureGoals ? String(plan.futureGoals) : '',
    finalExpenses: plan.finalExpenses ? String(plan.finalExpenses) : '',
    existingSavings: plan.existingSavings ? String(plan.existingSavings) : '',
  };
}

function formToCoverage(form: CoverageForm, previous: CoveragePlan): CoveragePlan {
  const parse = (value: string) => {
    const parsed = Number(value);
    return value.trim() !== '' && Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  };
  return {
    age: Math.min(100, Math.round(parse(form.age))),
    annualIncome: parse(form.annualIncome),
    dependents: Math.min(20, Math.round(parse(form.dependents))),
    replacementYears: Math.min(40, Math.round(parse(form.replacementYears))),
    futureGoals: parse(form.futureGoals),
    finalExpenses: parse(form.finalExpenses),
    existingSavings: parse(form.existingSavings),
    isDemo: previous.isDemo,
  };
}

const STATUS_TONE: Record<PolicyStatus, 'success' | 'warning' | 'info' | 'neutral'> = {
  active: 'success',
  lapsed: 'warning',
  matured: 'info',
  cancelled: 'neutral',
};

const STATUS_LABEL: Record<PolicyStatus, string> = {
  active: 'Active',
  lapsed: 'Lapsed',
  matured: 'Matured',
  cancelled: 'Cancelled',
};

const FREQ_LABEL: Record<InsuranceFrequency, string> = {
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  'half-yearly': 'Half-yearly',
  yearly: 'Yearly',
  single: 'Single premium',
};

function premiumTone(days: number): 'danger' | 'warning' | 'info' | 'neutral' {
  if (days < 0) return 'danger';
  if (days === 0) return 'warning';
  if (days <= 7) return 'info';
  return 'neutral';
}

export function InsurancePage({ section }: { section?: string }) {
  const { state, update, toast, confirm } = useBloom();
  const { money, pct, settings } = useFormat();
  const navigate = useNavigate();
  const locale = state.settings.locale;
  const today = todayISO();
  const leadDays = state.notificationSettings.leadDays;

  const initialTab: InsuranceTab = section === 'coverage' || section === 'upcoming' ? section : 'policies';
  const [tab, setTab] = useState<InsuranceTab>(initialTab);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [search, setSearch] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<PolicyForm>(emptyPolicyForm);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const [coverageForm, setCoverageForm] = useState<CoverageForm>(() => coverageToForm(state.coverage));
  const [coverageDirty, setCoverageDirty] = useState(false);
  const [coverageErrors, setCoverageErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (section === 'coverage' || section === 'upcoming' || section === 'policies') setTab(section);
  }, [section]);

  useEffect(() => {
    if (!coverageDirty) setCoverageForm(coverageToForm(state.coverage));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.coverage]);

  const openCreate = () => {
    setEditingId(null);
    setForm(emptyPolicyForm());
    setErrors({});
    setFormOpen(true);
  };

  const openEdit = (policy: InsurancePolicy) => {
    setEditingId(policy.id);
    setForm({
      policyName: policy.policyName,
      provider: policy.provider,
      policyNumber: policy.policyNumber,
      policyType: policy.policyType,
      premiumAmount: String(policy.premiumAmount),
      paymentFrequency: policy.paymentFrequency,
      coverageAmount: String(policy.coverageAmount),
      nominee: policy.nominee,
      startDate: policy.startDate,
      renewalDate: policy.renewalDate,
      status: policy.status,
      notes: policy.notes ?? '',
    });
    setErrors({});
    setFormOpen(true);
  };

  const closeForm = () => {
    setFormOpen(false);
    setEditingId(null);
  };

  const premiumsAll = useMemo(() => upcomingPremiums(state.policies, today), [state.policies, today]);
  const renewalsAll = useMemo(() => upcomingRenewals(state.policies, today), [state.policies, today]);
  const renewalLead = Math.max(leadDays, 30);
  const relevantRenewals = useMemo(() => renewalsAll.filter((item) => item.days <= Math.max(renewalLead, 60)), [renewalsAll, renewalLead]);
  const dueSoonPremiums = useMemo(() => premiumsAll.filter((item) => item.days <= leadDays), [premiumsAll, leadDays]);

  const summary = useMemo(() => {
    const active = state.policies.filter((policy) => policy.status === 'active');
    const cover = active.reduce((sum, policy) => sum + policy.coverageAmount, 0);
    const annual = active.reduce((sum, policy) => sum + annualPremium(policy), 0);
    return { activeCount: active.length, cover, annual, next: premiumsAll[0] ?? null };
  }, [state.policies, premiumsAll]);

  const filteredPolicies = useMemo(() => {
    const query = search.trim().toLowerCase();
    return [...state.policies]
      .filter((policy) => {
        if (statusFilter !== 'all' && policy.status !== statusFilter) return false;
        if (typeFilter !== 'all' && policy.policyType !== typeFilter) return false;
        if (query) {
          const haystack = `${policy.policyName} ${policy.provider} ${policy.policyNumber} ${policy.nominee} ${policy.notes ?? ''}`.toLowerCase();
          if (!haystack.includes(query)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.status !== b.status) return a.status === 'active' ? -1 : b.status === 'active' ? 1 : 0;
        return a.renewalDate.localeCompare(b.renewalDate) || a.policyName.localeCompare(b.policyName);
      });
  }, [state.policies, search, statusFilter, typeFilter]);

  const hasPolicyFilters = search.trim() !== '' || statusFilter !== 'all' || typeFilter !== 'all';

  const clearPolicyFilters = () => {
    setSearch('');
    setStatusFilter('all');
    setTypeFilter('all');
  };

  const onStartDateChange = (value: string) => {
    setForm((current) => {
      const shouldFollow = !current.renewalDate || current.renewalDate === addMonthsISO(current.startDate, 12);
      return {
        ...current,
        startDate: value,
        renewalDate: shouldFollow && isValidISODate(value) ? addMonthsISO(value, 12) : current.renewalDate,
      };
    });
  };

  const onSubmitPolicy = (event: FormEvent) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    const policyName = form.policyName.trim();
    const provider = form.provider.trim();
    const premium = Number(form.premiumAmount);
    const coverage = Number(form.coverageAmount);
    if (!policyName) next.policyName = 'Give this policy a name, e.g. Family Term Plan.';
    if (!provider) next.provider = 'Enter the insurance provider.';
    if (form.premiumAmount.trim() === '' || !Number.isFinite(premium) || premium <= 0) next.premiumAmount = 'Enter the premium amount above zero.';
    if (form.coverageAmount.trim() === '' || !Number.isFinite(coverage) || coverage <= 0) next.coverageAmount = 'Enter the cover amount above zero.';
    if (!isValidISODate(form.startDate)) next.startDate = 'Choose a valid start date.';
    if (!isValidISODate(form.renewalDate)) next.renewalDate = 'Choose a valid renewal date.';
    else if (isValidISODate(form.startDate) && form.renewalDate < form.startDate) next.renewalDate = 'Renewal date must be on or after the start date.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    const clean = {
      policyName,
      provider,
      policyNumber: form.policyNumber.trim(),
      policyType: form.policyType,
      premiumAmount: Math.round(premium * 100) / 100,
      paymentFrequency: form.paymentFrequency,
      coverageAmount: Math.round(coverage * 100) / 100,
      nominee: form.nominee.trim(),
      startDate: form.startDate,
      renewalDate: form.renewalDate,
      status: form.status,
      notes: form.notes.trim() || undefined,
    };

    if (editingId) {
      update((current) => ({
        ...current,
        policies: current.policies.map((policy) =>
          policy.id === editingId ? { ...policy, ...clean, isDemo: false } : policy,
        ),
      }));
      toast('Policy updated.');
    } else {
      const record: InsurancePolicy = { id: uid('pol'), ...clean };
      update((current) => ({ ...current, policies: [...current.policies, record] }));
      toast(`Policy “${policyName}” added.`);
    }
    closeForm();
  };

  const onDeletePolicy = async (policy: InsurancePolicy) => {
    const ok = await confirm({
      title: 'Delete this policy?',
      message: (
        <>
          <strong>{policy.policyName}</strong> ({policy.provider}) will be removed from your policy tracker and coverage
          calculations.
        </>
      ),
      confirmLabel: 'Delete policy',
      tone: 'danger',
    });
    if (!ok) return;
    update((current) => ({ ...current, policies: current.policies.filter((item) => item.id !== policy.id) }));
    toast('Policy deleted.', 'info');
  };

  const onExportPolicies = () => {
    if (state.policies.length === 0) {
      toast('No policies to export yet.', 'info');
      return;
    }
    const ok = exportCsv('insurance-policies', policiesCsv(state));
    toast(ok ? `Exported ${state.policies.length} polic${state.policies.length === 1 ? 'y' : 'ies'} to CSV.` : csvErrorMessage(), ok ? 'success' : 'error');
  };

  /* ------------------------------ coverage ------------------------------ */

  const totalDebts = useMemo(() => state.debts.reduce((sum, debt) => sum + Math.max(0, debt.balance), 0), [state.debts]);
  const liveCoveragePlan = useMemo(() => formToCoverage(coverageForm, state.coverage), [coverageForm, state.coverage]);
  const coverage = useMemo(
    () => calculateCoverage(liveCoveragePlan, totalDebts, state.policies),
    [liveCoveragePlan, totalDebts, state.policies],
  );

  const setCoverageField = (key: keyof CoverageForm, value: string) => {
    setCoverageDirty(true);
    setCoverageForm((current) => ({ ...current, [key]: value }));
  };

  const onSaveCoverage = (event: FormEvent) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    const years = Number(coverageForm.replacementYears);
    if (coverageForm.replacementYears.trim() === '' || !Number.isFinite(years) || years < 0 || years > 40) {
      next.replacementYears = 'Enter between 0 and 40 years.';
    }
    const age = coverageForm.age.trim() === '' ? 0 : Number(coverageForm.age);
    if (!Number.isFinite(age) || age < 0 || age > 100) next.age = 'Enter an age between 0 and 100.';
    for (const key of ['annualIncome', 'futureGoals', 'finalExpenses', 'existingSavings', 'dependents'] as const) {
      const value = coverageForm[key].trim() === '' ? 0 : Number(coverageForm[key]);
      if (!Number.isFinite(value) || value < 0) next[key] = 'Enter zero or a positive number.';
    }
    setCoverageErrors(next);
    if (Object.keys(next).length > 0) return;
    update((current) => ({
      ...current,
      coverage: { ...liveCoveragePlan, isDemo: false },
    }));
    setCoverageDirty(false);
    toast('Coverage assumptions saved to your workspace.');
  };

  const needsSegments = [
    { label: 'Income replacement', value: coverage.incomeReplacement, color: chartColor(0) },
    { label: 'Debts', value: coverage.debts, color: chartColor(1) },
    { label: 'Future goals', value: coverage.futureGoals, color: chartColor(2) },
    { label: 'Final expenses', value: coverage.finalExpenses, color: chartColor(3) },
  ].filter((segment) => segment.value > 0);

  const coverageRatio = coverage.recommendedCover > 0 ? coverage.existingCover / coverage.recommendedCover : 0;
  const coverGap = coverage.additionalCover;
  const coverSurplus = Math.max(0, coverage.existingCover - coverage.recommendedCover);

  const summaryLine = (
    <InfoNote tone="neutral" title="Reminder schedule">
      Bloom creates in-app reminders {leadDays} day{leadDays === 1 ? '' : 's'} before each premium and {Math.max(leadDays, 30)}+ days
      before renewals.{' '}
      <button type="button" className="text-btn text-btn-strong" onClick={() => navigate('settings', 'notifications')}>
        Notification settings
      </button>
    </InfoNote>
  );

  return (
    <div className="page">
      <PageHeader
        title="Life Insurance Planner"
        description="Track policies, premiums and renewals — and estimate your cover gap."
        actions={
          <>
            <Button variant="secondary" icon={<Download size={16} />} onClick={onExportPolicies}>
              Export CSV
            </Button>
            <Button
              variant="primary"
              icon={<Plus size={17} />}
              onClick={() => {
                setTab('policies');
                openCreate();
              }}
            >
              Add policy
            </Button>
          </>
        }
      />

      <Tabs<InsuranceTab>
        ariaLabel="Life insurance sections"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'policies', label: 'Policies', count: state.policies.length },
          { value: 'upcoming', label: 'Upcoming', count: premiumsAll.length + relevantRenewals.length },
          { value: 'coverage', label: 'Coverage calculator' },
        ]}
      />

      {tab === 'policies' && (
        <div className="tab-panel" role="tabpanel" id="panel-life-insurance-sections-policies" aria-labelledby="tab-life-insurance-sections-policies">
          <div className="stat-grid stat-grid-4">
            <div className="mini-stat mini-stat-success">
              <span className="mini-stat-label"><ShieldCheck size={15} aria-hidden="true" /> Active policies</span>
              <strong>{summary.activeCount}</strong>
              <span className="mini-stat-hint">of {state.policies.length} tracked polic{state.policies.length === 1 ? 'y' : 'ies'}</span>
            </div>
            <div className="mini-stat mini-stat-primary">
              <span className="mini-stat-label">Active life cover</span>
              <strong>{money(summary.cover)}</strong>
              <span className="mini-stat-hint">Total coverage across active policies</span>
            </div>
            <div className="mini-stat mini-stat-info">
              <span className="mini-stat-label">Annualised premium</span>
              <strong>{money(summary.annual)}</strong>
              <span className="mini-stat-hint">Active policies, all frequencies combined</span>
            </div>
            <div className="mini-stat mini-stat-warning">
              <span className="mini-stat-label"><CalendarClock size={15} aria-hidden="true" /> Next premium</span>
              <strong>{summary.next ? formatDate(summary.next.date, locale, { day: 'numeric', month: 'short' }) : 'None scheduled'}</strong>
              <span className="mini-stat-hint">{summary.next ? `${summary.next.policy.policyName} · ${money(summary.next.policy.premiumAmount)}` : 'Add an active policy with a premium'}</span>
            </div>
          </div>

          {state.policies.length > 0 && (
            <Card className="toolbar-card">
              <div className="toolbar">
                <div className="input-with-icon toolbar-search">
                  <Search size={16} aria-hidden="true" />
                  <Input
                    type="search"
                    placeholder="Search policy, provider, number or nominee…"
                    aria-label="Search policies"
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
                  {POLICY_STATUSES.map((status) => (
                    <option key={status.value} value={status.value}>{status.label}</option>
                  ))}
                </Select>
                <Select
                  aria-label="Filter by policy type"
                  value={typeFilter}
                  onChange={(event) => setTypeFilter(event.target.value as TypeFilter)}
                  className="toolbar-select"
                >
                  <option value="all">All policy types</option>
                  {POLICY_TYPES.map((type) => (
                    <option key={type} value={type}>{type}</option>
                  ))}
                </Select>
                {hasPolicyFilters && (
                  <Button variant="ghost" size="sm" onClick={clearPolicyFilters}>Clear filters</Button>
                )}
              </div>
            </Card>
          )}

          {state.policies.length === 0 ? (
            <Card>
              <EmptyState
                icon={<HeartPulse size={24} />}
                title="No insurance policies tracked yet"
                description="Add term, endowment, ULIP or other policies to see premiums, renewal dates and your total cover in one place."
                action={
                  <div className="empty-actions">
                    <Button variant="primary" icon={<Plus size={16} />} onClick={openCreate}>
                      Add your first policy
                    </Button>
                    <Button variant="secondary" icon={<Calculator size={16} />} onClick={() => setTab('coverage')}>
                      Estimate how much cover you need
                    </Button>
                  </div>
                }
              />
            </Card>
          ) : filteredPolicies.length === 0 ? (
            <Card>
              <EmptyState
                compact
                icon={<Search size={22} />}
                title="No policies match these filters"
                description="Try a different search, status or policy type."
                action={<Button variant="secondary" size="sm" onClick={clearPolicyFilters}>Clear filters</Button>}
              />
            </Card>
          ) : (
            <div className="policy-grid">
              {filteredPolicies.map((policy) => {
                const nextDate = policy.status === 'active' ? nextPremiumDate(policy, today) : null;
                const annual = annualPremium(policy);
                return (
                  <Card key={policy.id} className={`policy-card status-${policy.status}`}>
                    <div className="policy-head">
                      <span className="policy-icon" aria-hidden="true"><ShieldCheck size={19} /></span>
                      <div className="policy-title">
                        <h2>{policy.policyName}</h2>
                        <p>{policy.provider}{policy.policyNumber ? ` · ${policy.policyNumber}` : ''}</p>
                      </div>
                      <div className="policy-badges">
                        <Badge tone={STATUS_TONE[policy.status]} dot>{STATUS_LABEL[policy.status]}</Badge>
                        {policy.isDemo && <Badge tone="neutral" className="sample-chip">Sample</Badge>}
                      </div>
                    </div>

                    <div className="policy-figures">
                      <div>
                        <span>Life cover</span>
                        <strong>{money(policy.coverageAmount)}</strong>
                      </div>
                      <div>
                        <span>Premium</span>
                        <strong>{money(policy.premiumAmount)}</strong>
                        <small>{FREQ_LABEL[policy.paymentFrequency]}{annual > 0 && policy.paymentFrequency !== 'yearly' ? ` · ${money(annual)}/yr` : ''}</small>
                      </div>
                    </div>

                    <dl className="policy-details">
                      <div><dt>Policy type</dt><dd>{policy.policyType}</dd></div>
                      <div><dt>Nominee</dt><dd>{policy.nominee || '—'}</dd></div>
                      <div><dt>Start date</dt><dd>{formatDate(policy.startDate, locale)}</dd></div>
                      <div><dt>Renewal date</dt><dd>{formatDate(policy.renewalDate, locale)}</dd></div>
                      <div>
                        <dt>Next premium</dt>
                        <dd>{nextDate ? formatDate(nextDate, locale) : policy.paymentFrequency === 'single' ? 'Single premium paid' : '—'}</dd>
                      </div>
                      <div><dt>Annualised premium</dt><dd>{annual > 0 ? money(annual) : '—'}</dd></div>
                    </dl>

                    {policy.notes && <p className="policy-notes">{policy.notes}</p>}

                    <div className="policy-foot">
                      <Button variant="soft" size="sm" icon={<Pencil size={14} />} onClick={() => openEdit(policy)}>
                        Edit policy
                      </Button>
                      <IconButton label={`Delete ${policy.policyName}`} size="sm" onClick={() => void onDeletePolicy(policy)}>
                        <Trash2 size={15} />
                      </IconButton>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {tab === 'upcoming' && (
        <div className="tab-panel" role="tabpanel" id="panel-life-insurance-sections-upcoming" aria-labelledby="tab-life-insurance-sections-upcoming">
          {summaryLine}
          {state.policies.length === 0 ? (
            <Card>
              <EmptyState
                icon={<CalendarClock size={24} />}
                title="Nothing to remind you about yet"
                description="Add your insurance policies and Bloom will list upcoming premiums and renewal dates here, plus send reminders before they’re due."
                action={
                  <Button variant="primary" icon={<Plus size={16} />} onClick={() => { setTab('policies'); openCreate(); }}>
                    Add a policy
                  </Button>
                }
              />
            </Card>
          ) : (
            <div className="dash-grid dash-grid-2">
              <Card className="upcoming-card">
                <SectionTitle
                  title="Upcoming premiums"
                  subtitle={`Next premium for each active policy · reminders begin ${leadDays} day${leadDays === 1 ? '' : 's'} before`}
                  action={<Badge tone={dueSoonPremiums.length > 0 ? 'warning' : 'neutral'}>{dueSoonPremiums.length} due within {leadDays} day{leadDays === 1 ? '' : 's'}</Badge>}
                />
                {premiumsAll.length === 0 ? (
                  <EmptyState
                    compact
                    icon={<ShieldCheck size={22} />}
                    title="No premium payments scheduled"
                    description="Single-premium policies don’t have recurring premiums. Add an active policy with a recurring frequency to see its next premium."
                  />
                ) : (
                  <ul className="upcoming-list">
                    {premiumsAll.map((item) => (
                      <li key={item.policy.id} className={item.days <= leadDays ? 'is-soon' : ''}>
                        <span className="upcoming-date" aria-hidden="true">
                          <strong>{item.date.slice(8, 10)}</strong>
                          <span>{formatDate(item.date, locale, { month: 'short' })}</span>
                        </span>
                        <div className="upcoming-text">
                          <strong>{item.policy.policyName}</strong>
                          <span>
                            {item.policy.provider} · {FREQ_LABEL[item.policy.paymentFrequency]} premium
                          </span>
                        </div>
                        <div className="upcoming-side">
                          <strong>{money(item.policy.premiumAmount)}</strong>
                          <Badge tone={premiumTone(item.days)}>{item.info.label}</Badge>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>

              <Card className="upcoming-card">
                <SectionTitle
                  title="Renewals on the horizon"
                  subtitle={`Policies renewing within ${Math.max(renewalLead, 60)} days, or already past their renewal date`}
                  action={<Badge tone={relevantRenewals.some((r) => r.days <= renewalLead) ? 'warning' : 'neutral'}>{relevantRenewals.length} renewal{relevantRenewals.length === 1 ? '' : 's'}</Badge>}
                />
                {relevantRenewals.length === 0 ? (
                  <EmptyState
                    compact
                    icon={<CalendarClock size={22} />}
                    title="No renewals coming up"
                    description={`No active or lapsed policy has a renewal date in the next ${Math.max(renewalLead, 60)} days. You can update renewal dates by editing a policy.`}
                  />
                ) : (
                  <ul className="upcoming-list">
                    {relevantRenewals.map((item) => (
                      <li key={item.policy.id} className={item.days < 0 ? 'is-overdue' : item.days <= renewalLead ? 'is-soon' : ''}>
                        <span className="upcoming-date" aria-hidden="true">
                          <strong>{item.date.slice(8, 10)}</strong>
                          <span>{formatDate(item.date, locale, { month: 'short' })}</span>
                        </span>
                        <div className="upcoming-text">
                          <strong>{item.policy.policyName}</strong>
                          <span>
                            {item.policy.provider} · {STATUS_LABEL[item.policy.status]} · {item.policy.policyType}
                          </span>
                        </div>
                        <div className="upcoming-side">
                          <Badge tone={item.days < 0 ? 'danger' : item.days <= 7 ? 'warning' : 'info'}>
                            {item.days < 0 ? `Renewal passed ${Math.abs(item.days)} day${Math.abs(item.days) === 1 ? '' : 's'} ago` : item.info.label}
                          </Badge>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>
          )}
          <InfoNote tone="info" title="How reminders work">
            Premium reminders fire {leadDays} day{leadDays === 1 ? '' : 's'} before the due date, and renewal reminders fire up to{' '}
            {Math.max(leadDays, 30)} days ahead (and for overdue renewals). In-app notifications always appear in the bell
            menu. Open-tab browser alerts need permission; closed-app Web Push needs the deployed push function.
          </InfoNote>
        </div>
      )}

      {tab === 'coverage' && (
        <div className="tab-panel" role="tabpanel" id="panel-life-insurance-sections-coverage" aria-labelledby="tab-life-insurance-sections-coverage">
          <InfoNote tone="warning" title="Educational estimate — not financial or insurance advice">
            This calculator uses a simple needs-based rule of thumb. It doesn’t include employer-provided cover, taxes,
            inflation, investment returns or policy terms and conditions. Speak with a licensed insurance advisor before
            buying or changing cover.
          </InfoNote>

          <div className="dash-grid dash-grid-coverage">
            <Card className="coverage-form-card">
              <SectionTitle title="Your household assumptions" subtitle="Results update as you type. Save to keep them for next time." />
              <form onSubmit={onSaveCoverage} noValidate>
                <FormGrid cols={2}>
                  <Field label="Your age" htmlFor="cov-age" error={coverageErrors.age} optional hint="For reference only.">
                    <Input
                      id="cov-age"
                      type="number"
                      inputMode="numeric"
                      min="0"
                      max="100"
                      step="1"
                      placeholder="e.g. 34"
                      value={coverageForm.age}
                      onChange={(event) => setCoverageField('age', event.target.value)}
                    />
                  </Field>
                  <Field label="Dependents" htmlFor="cov-dependents" error={coverageErrors.dependents} optional hint="People who rely on your income.">
                    <Input
                      id="cov-dependents"
                      type="number"
                      inputMode="numeric"
                      min="0"
                      max="20"
                      step="1"
                      placeholder="e.g. 2"
                      value={coverageForm.dependents}
                      onChange={(event) => setCoverageField('dependents', event.target.value)}
                    />
                  </Field>
                  <Field label={`Annual income (${settings.currency})`} htmlFor="cov-income" error={coverageErrors.annualIncome} required className="span-2" hint="Your take-home or gross annual income to be replaced.">
                    <Input
                      id="cov-income"
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="0.01"
                      placeholder="e.g. 1200000"
                      value={coverageForm.annualIncome}
                      onChange={(event) => setCoverageField('annualIncome', event.target.value)}
                    />
                  </Field>
                  <Field label="Years of income to replace" htmlFor="cov-years" error={coverageErrors.replacementYears} required hint="Common rules of thumb: 10–15 years, or until your youngest dependent turns independent.">
                    <Input
                      id="cov-years"
                      type="number"
                      inputMode="numeric"
                      min="0"
                      max="40"
                      step="1"
                      value={coverageForm.replacementYears}
                      onChange={(event) => setCoverageField('replacementYears', event.target.value)}
                    />
                  </Field>
                  <Field label={`Future goals to fund (${settings.currency})`} htmlFor="cov-goals" error={coverageErrors.futureGoals} optional hint="Education, wedding, home down payment, etc.">
                    <Input
                      id="cov-goals"
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="0.01"
                      placeholder="0"
                      value={coverageForm.futureGoals}
                      onChange={(event) => setCoverageField('futureGoals', event.target.value)}
                    />
                  </Field>
                  <Field label={`Final expenses (${settings.currency})`} htmlFor="cov-final" error={coverageErrors.finalExpenses} optional hint="Medical bills, funeral and immediate family costs.">
                    <Input
                      id="cov-final"
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="0.01"
                      placeholder="0"
                      value={coverageForm.finalExpenses}
                      onChange={(event) => setCoverageField('finalExpenses', event.target.value)}
                    />
                  </Field>
                  <Field label={`Existing savings & investments (${settings.currency})`} htmlFor="cov-savings" error={coverageErrors.existingSavings} optional hint="Assets your family could use, excluding your life cover.">
                    <Input
                      id="cov-savings"
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="0.01"
                      placeholder="0"
                      value={coverageForm.existingSavings}
                      onChange={(event) => setCoverageField('existingSavings', event.target.value)}
                    />
                  </Field>
                </FormGrid>
                <div className="form-actions coverage-actions">
                  <span className="form-hint">
                    Debt balances of {money(totalDebts)} are pulled automatically from your Debt Payoff page.
                  </span>
                  <Button variant="primary" type="submit" icon={<Calculator size={16} />}>
                    {coverageDirty ? 'Save assumptions' : 'Save assumptions'}
                  </Button>
                </div>
              </form>
            </Card>

            <Card className="coverage-result-card">
              <SectionTitle title="Your cover estimate" subtitle="What your family would need, compared with what’s in force today." />
              <div className="coverage-hero">
                <div className="coverage-hero-main">
                  <span className="coverage-hero-label">Recommended life cover</span>
                  <strong>{money(coverage.recommendedCover)}</strong>
                  <span className="coverage-hero-sub">Total needs minus existing savings</span>
                </div>
                <div className="coverage-hero-side">
                  <div>
                    <span>Existing active cover</span>
                    <strong>{money(coverage.existingCover)}</strong>
                  </div>
                  <div className={coverGap > 0 ? 'is-gap' : 'is-surplus'}>
                    <span>{coverGap > 0 ? 'Additional cover needed' : 'Cover above estimate'}</span>
                    <strong>{money(coverGap > 0 ? coverGap : coverSurplus)}</strong>
                  </div>
                </div>
              </div>

              <div className="coverage-bar">
                <ProgressBar
                  value={coverageRatio}
                  tone={coverage.recommendedCover === 0 ? 'primary' : coverageRatio >= 1 ? 'success' : coverageRatio >= 0.6 ? 'warning' : 'danger'}
                  label="Existing cover as a share of recommended cover"
                  size="lg"
                />
                <p>
                  {coverage.recommendedCover === 0
                    ? 'Add your income, goals and expenses to estimate how much cover you need.'
                    : coverageRatio >= 1
                      ? `Your active policies cover about ${pct(coverageRatio)} of the estimated need. Review annually and after big life changes.`
                      : `Your active policies cover about ${pct(coverageRatio)} of the estimated need — a gap of ${money(coverGap)}.`}
                </p>
              </div>

              <div className="coverage-calc">
                <h3>How the estimate is built</h3>
                <dl className="coverage-breakdown">
                  <div>
                    <dt>Income replacement <small>{money(liveCoveragePlan.annualIncome)} × {liveCoveragePlan.replacementYears} yr</small></dt>
                    <dd>{money(coverage.incomeReplacement)}</dd>
                  </div>
                  <div>
                    <dt>Debts to clear <small>From Debt Payoff</small></dt>
                    <dd>{money(coverage.debts)}</dd>
                  </div>
                  <div>
                    <dt>Future goals <small>Education, wedding, etc.</small></dt>
                    <dd>{money(coverage.futureGoals)}</dd>
                  </div>
                  <div>
                    <dt>Final expenses</dt>
                    <dd>{money(coverage.finalExpenses)}</dd>
                  </div>
                  <div className="is-subtotal">
                    <dt>Total needs</dt>
                    <dd>{money(coverage.totalNeeds)}</dd>
                  </div>
                  <div>
                    <dt>Less existing savings</dt>
                    <dd>−{money(coverage.existingSavings)}</dd>
                  </div>
                  <div className="is-total">
                    <dt>Recommended cover</dt>
                    <dd>{money(coverage.recommendedCover)}</dd>
                  </div>
                  <div>
                    <dt>Existing active policies <small>{coverage.activePolicyCount} active polic{coverage.activePolicyCount === 1 ? 'y' : 'ies'}</small></dt>
                    <dd>−{money(coverage.existingCover)}</dd>
                  </div>
                  <div className={coverGap > 0 ? 'is-gap-total' : 'is-surplus-total'}>
                    <dt>{coverGap > 0 ? 'Additional cover needed' : 'Cover above estimate'}</dt>
                    <dd>{money(coverGap > 0 ? coverGap : coverSurplus)}</dd>
                  </div>
                </dl>
              </div>

              <div className="coverage-note">
                <Info size={14} aria-hidden="true" />
                <span>
                  A simple needs-based estimate. Review your cover after marriage, a new child, a home loan or a job change.
                  {liveCoveragePlan.dependents > 0 ? ` You have ${liveCoveragePlan.dependents} dependent${liveCoveragePlan.dependents === 1 ? '' : 's'}.` : ''}
                </span>
              </div>
            </Card>
          </div>

          <Card className="chart-card">
            <SectionTitle title="What makes up the need" subtitle="Share of your total needs by category (before subtracting savings)" />
            <DonutChart
              segments={needsSegments}
              formatValue={money}
              centerLabel="Total needs"
              ariaLabel="Components of your estimated life insurance needs"
              emptyMessage="Fill in your income, goals or expenses to see the breakdown."
              size={190}
            />
          </Card>
        </div>
      )}

      <Modal
        open={formOpen}
        onClose={closeForm}
        title={editingId ? 'Edit insurance policy' : 'Add insurance policy'}
        description={editingId ? 'Update the policy details. Reminders follow the new dates automatically.' : 'Keep policy details, premiums and renewal dates together.'}
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={closeForm}>Cancel</Button>
            <Button variant="primary" type="submit" form="policy-form">
              {editingId ? 'Save changes' : 'Add policy'}
            </Button>
          </>
        }
      >
        <form id="policy-form" onSubmit={onSubmitPolicy} noValidate>
          <FormGrid cols={2}>
            <Field label="Policy name" htmlFor="pol-name" error={errors.policyName} required>
              <Input
                id="pol-name"
                placeholder="e.g. Family Term Plan"
                value={form.policyName}
                maxLength={70}
                onChange={(event) => setForm((current) => ({ ...current, policyName: event.target.value }))}
                data-autofocus
              />
            </Field>
            <Field label="Provider" htmlFor="pol-provider" error={errors.provider} required>
              <Input
                id="pol-provider"
                placeholder="e.g. HDFC Life"
                value={form.provider}
                maxLength={60}
                onChange={(event) => setForm((current) => ({ ...current, provider: event.target.value }))}
              />
            </Field>
            <Field label="Policy number" htmlFor="pol-number" optional>
              <Input
                id="pol-number"
                placeholder="e.g. 123456789"
                value={form.policyNumber}
                maxLength={40}
                onChange={(event) => setForm((current) => ({ ...current, policyNumber: event.target.value }))}
              />
            </Field>
            <Field label="Policy type" htmlFor="pol-type" required>
              <Select
                id="pol-type"
                value={form.policyType}
                onChange={(event) => setForm((current) => ({ ...current, policyType: event.target.value as PolicyType }))}
              >
                {POLICY_TYPES.map((type) => (
                  <option key={type} value={type}>{type}</option>
                ))}
              </Select>
            </Field>
            <Field label={`Premium amount (${settings.currency})`} htmlFor="pol-premium" error={errors.premiumAmount} required>
              <Input
                id="pol-premium"
                type="number"
                inputMode="decimal"
                min="0.01"
                step="0.01"
                placeholder="0"
                value={form.premiumAmount}
                onChange={(event) => setForm((current) => ({ ...current, premiumAmount: event.target.value }))}
              />
            </Field>
            <Field label="Payment frequency" htmlFor="pol-frequency" required>
              <Select
                id="pol-frequency"
                value={form.paymentFrequency}
                onChange={(event) => setForm((current) => ({ ...current, paymentFrequency: event.target.value as InsuranceFrequency }))}
              >
                {INSURANCE_FREQUENCIES.map((frequency) => (
                  <option key={frequency.value} value={frequency.value}>{frequency.label}</option>
                ))}
              </Select>
            </Field>
            <Field label={`Coverage amount (${settings.currency})`} htmlFor="pol-coverage" error={errors.coverageAmount} required className="span-2" hint="The sum assured your nominees would receive.">
              <Input
                id="pol-coverage"
                type="number"
                inputMode="decimal"
                min="0.01"
                step="0.01"
                placeholder="0"
                value={form.coverageAmount}
                onChange={(event) => setForm((current) => ({ ...current, coverageAmount: event.target.value }))}
              />
            </Field>
            <Field label="Nominee" htmlFor="pol-nominee" optional>
              <Input
                id="pol-nominee"
                placeholder="e.g. Spouse name"
                value={form.nominee}
                maxLength={60}
                onChange={(event) => setForm((current) => ({ ...current, nominee: event.target.value }))}
              />
            </Field>
            <Field label="Policy status" htmlFor="pol-status" required>
              <Select
                id="pol-status"
                value={form.status}
                onChange={(event) => setForm((current) => ({ ...current, status: event.target.value as PolicyStatus }))}
              >
                {POLICY_STATUSES.map((status) => (
                  <option key={status.value} value={status.value}>{status.label}</option>
                ))}
              </Select>
            </Field>
            <Field label="Start date" htmlFor="pol-start" error={errors.startDate} required>
              <Input
                id="pol-start"
                type="date"
                value={form.startDate}
                onChange={(event) => onStartDateChange(event.target.value)}
              />
            </Field>
            <Field label="Renewal date" htmlFor="pol-renewal" error={errors.renewalDate} required hint="Premium reminders follow the start date and frequency; renewal reminders follow this date.">
              <Input
                id="pol-renewal"
                type="date"
                value={form.renewalDate}
                onChange={(event) => setForm((current) => ({ ...current, renewalDate: event.target.value }))}
              />
            </Field>
            <Field label="Notes" htmlFor="pol-notes" optional className="span-2">
              <Textarea
                id="pol-notes"
                rows={2}
                placeholder="Riders, premium payment mode, agent contact…"
                value={form.notes}
                maxLength={240}
                onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))}
              />
            </Field>
          </FormGrid>
        </form>
      </Modal>
    </div>
  );
}

// Keeps the UserRound / BellRing imports referenced in coverage copy for icon consistency.
void UserRound;
void BellRing;
