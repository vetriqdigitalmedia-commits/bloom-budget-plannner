import { useMemo, useState, type FormEvent } from 'react';
import {
  Calculator,
  ChartLine,
  Download,
  Info,
  Pencil,
  Play,
  Plus,
  Save,
  Search,
  Sparkles,
  Trash2,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type { SipPlan } from '../types';
import { useBloom } from '../store/BloomProvider';
import { useFormat } from '../components/useFormat';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  FormActions,
  FormGrid,
  IconButton,
  InfoNote,
  Input,
  Modal,
  PageHeader,
  SectionTitle,
  StatCard,
  Tabs,
} from '../components/ui';
import { LineAreaChart } from '../components/charts';
import { calculateSip } from '../lib/calc';
import { LIMITS } from '../lib/constants';
import { formatDate, isValidISODate, todayISO } from '../lib/dates';
import { uid } from '../lib/format';
import { sipPlansCsv, type CsvCell } from '../lib/csv';
import { csvErrorMessage, exportCsv } from '../lib/exports';

interface CalcInputs {
  monthly: string;
  annualReturn: string;
  years: string;
  stepUp: string;
  startDate: string;
}

type TableTab = 'yearly' | 'monthly';

const defaults = (today: string): CalcInputs => ({
  monthly: '10000',
  annualReturn: '12',
  years: '15',
  stepUp: '0',
  startDate: today,
});

function num(value: string, fallback = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function SipPage() {
  const { state, update, toast, confirm } = useBloom();
  const { money, compact, pct, settings } = useFormat();
  const today = todayISO();

  const [inputs, setInputs] = useState<CalcInputs>(() => defaults(today));
  const [activePlanId, setActivePlanId] = useState<string | null>(null);
  const [tableTab, setTableTab] = useState<TableTab>('yearly');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const [saveOpen, setSaveOpen] = useState(false);
  const [planName, setPlanName] = useState('');
  const [planNameError, setPlanNameError] = useState<string | null>(null);

  const [planSearch, setPlanSearch] = useState('');

  const activePlan = useMemo(
    () => state.sipPlans.find((plan) => plan.id === activePlanId) ?? null,
    [state.sipPlans, activePlanId],
  );

  const parsed = useMemo(
    () => ({
      monthlyInvestment: Math.max(0, num(inputs.monthly)),
      annualReturn: num(inputs.annualReturn),
      years: Math.max(1, Math.round(num(inputs.years, 1))),
      stepUpPct: Math.max(0, num(inputs.stepUp)),
      startDate: isValidISODate(inputs.startDate) ? inputs.startDate : today,
    }),
    [inputs, today],
  );

  const result = useMemo(() => calculateSip(parsed, today), [parsed, today]);

  const set = (key: keyof CalcInputs, value: string) => {
    setInputs((current) => ({ ...current, [key]: value }));
  };

  const validateInputs = (): boolean => {
    const next: Record<string, string> = {};
    if (inputs.monthly.trim() === '' || num(inputs.monthly) <= 0) next.monthly = 'Enter a monthly investment above zero.';
    const rate = num(inputs.annualReturn, Number.NaN);
    if (inputs.annualReturn.trim() === '' || !Number.isFinite(rate) || rate < LIMITS.sipReturn.min || rate > LIMITS.sipReturn.max) {
      next.annualReturn = `Enter an expected return between ${LIMITS.sipReturn.min}% and ${LIMITS.sipReturn.max}%.`;
    }
    const years = num(inputs.years, Number.NaN);
    if (inputs.years.trim() === '' || !Number.isFinite(years) || years < LIMITS.sipYears.min || years > LIMITS.sipYears.max) {
      next.years = `Enter a duration between ${LIMITS.sipYears.min} and ${LIMITS.sipYears.max} years.`;
    }
    const step = inputs.stepUp.trim() === '' ? 0 : num(inputs.stepUp, Number.NaN);
    if (!Number.isFinite(step) || step < LIMITS.sipStepUp.min || step > LIMITS.sipStepUp.max) {
      next.stepUp = `Enter a step-up between ${LIMITS.sipStepUp.min}% and ${LIMITS.sipStepUp.max}%, or 0.`;
    }
    if (!isValidISODate(inputs.startDate)) next.startDate = 'Choose a valid start date.';
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const currentPlanValues = () => ({
    monthlyInvestment: Math.round(parsed.monthlyInvestment * 100) / 100,
    annualReturn: Math.max(0, Math.min(LIMITS.sipReturn.max, parsed.annualReturn)),
    years: Math.min(LIMITS.sipYears.max, Math.max(LIMITS.sipYears.min, parsed.years)),
    stepUpPct: Math.max(0, Math.min(LIMITS.sipStepUp.max, parsed.stepUpPct)),
    startDate: parsed.startDate,
  });

  const updateActivePlan = () => {
    if (!activePlan) return;
    if (!validateInputs()) return;
    const values = currentPlanValues();
    update((current) => ({
      ...current,
      sipPlans: current.sipPlans.map((plan) =>
        plan.id === activePlan.id ? { ...plan, ...values, isDemo: false } : plan,
      ),
    }));
    toast(`“${activePlan.name}” updated with the current calculator values.`);
  };

  const openSaveAsNew = () => {
    if (!validateInputs()) return;
    setPlanName(activePlan ? `${activePlan.name} (copy)` : `SIP · ${money(parsed.monthlyInvestment)}/mo for ${parsed.years} yr`);
    setPlanNameError(null);
    setSaveOpen(true);
  };

  const onSaveNew = (event: FormEvent) => {
    event.preventDefault();
    const name = planName.trim();
    if (!name) {
      setPlanNameError('Give this plan a name so you can recognise it later.');
      return;
    }
    const record: SipPlan = { id: uid('sip'), name, ...currentPlanValues() };
    update((current) => ({ ...current, sipPlans: [...current.sipPlans, record] }));
    setActivePlanId(record.id);
    setSaveOpen(false);
    toast(`Plan “${name}” saved. Tweak and press Update plan anytime.`);
  };

  const openPlan = (plan: SipPlan) => {
    setInputs({
      monthly: String(plan.monthlyInvestment),
      annualReturn: String(plan.annualReturn),
      years: String(plan.years),
      stepUp: String(plan.stepUpPct),
      startDate: plan.startDate ?? today,
    });
    setActivePlanId(plan.id);
    setErrors({});
    toast(`Loaded “${plan.name}” into the calculator.`, 'info');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const onDeletePlan = async (plan: SipPlan) => {
    const ok = await confirm({
      title: 'Delete this saved plan?',
      message: (
        <>
          <strong>{plan.name}</strong> will be removed from your saved SIP plans. The calculator stays as it is.
        </>
      ),
      confirmLabel: 'Delete plan',
      tone: 'danger',
    });
    if (!ok) return;
    update((current) => ({ ...current, sipPlans: current.sipPlans.filter((item) => item.id !== plan.id) }));
    if (activePlanId === plan.id) setActivePlanId(null);
    toast('Saved plan deleted.', 'info');
  };

  const filteredPlans = useMemo(() => {
    const query = planSearch.trim().toLowerCase();
    return state.sipPlans.filter((plan) => !query || plan.name.toLowerCase().includes(query));
  }, [state.sipPlans, planSearch]);

  const onExportPlans = () => {
    if (state.sipPlans.length === 0) {
      toast('No saved plans to export yet.', 'info');
      return;
    }
    const ok = exportCsv('sip-plans', sipPlansCsv(state, today));
    toast(ok ? `Exported ${state.sipPlans.length} saved plan${state.sipPlans.length === 1 ? '' : 's'} to CSV.` : csvErrorMessage(), ok ? 'success' : 'error');
  };

  const onExportProjection = () => {
    let rows: CsvCell[][];
    if (tableTab === 'yearly') {
      rows = [
        ['Year', 'Calendar year', 'Total invested (estimate)', 'Estimated returns', 'Estimated value'],
        ...result.yearly.map((row) => [
          `Year ${row.year}`,
          Number(parsed.startDate.slice(0, 4)) + row.year - 1,
          row.invested.toFixed(2),
          row.returns.toFixed(2),
          row.value.toFixed(2),
        ]),
      ];
    } else {
      rows = [
        ['Month', 'Date', 'Contribution', 'Total invested (estimate)', 'Estimated returns', 'Estimated value'],
        ...result.monthly.map((row) => [
          row.month,
          row.date,
          row.contribution.toFixed(2),
          row.invested.toFixed(2),
          row.returns.toFixed(2),
          row.value.toFixed(2),
        ]),
      ];
    }
    const ok = exportCsv(`sip-projection-${tableTab}`, rows);
    toast(ok ? `Exported the ${tableTab} projection to CSV.` : csvErrorMessage(), ok ? 'success' : 'error');
  };

  const chartLabels = result.yearly.map((row) => `Yr ${row.year}`);
  const investedSeries = result.yearly.map((row) => row.invested);
  const valueSeries = result.yearly.map((row) => row.value);
  const projectionTitle = activePlan ? activePlan.name : 'Current calculator inputs';

  return (
    <div className="page">
      <PageHeader
        title="SIP Investment Planner"
        description="Estimate how regular monthly investing could grow over time."
        actions={
          <Button variant="secondary" icon={<Download size={16} />} onClick={onExportPlans}>
            Export saved plans
          </Button>
        }
      />

      <Card className="sip-calc-card">
        <div className="sip-calc-grid">
          <div className="sip-inputs">
            <div className="sip-inputs-head">
              <span className="sip-inputs-icon" aria-hidden="true"><Calculator size={18} /></span>
              <div>
                <h2>Your monthly investment plan</h2>
                <p>Adjust the numbers — projections update instantly.</p>
              </div>
            </div>
            <FormGrid cols={2}>
              <Field label={`Monthly investment (${settings.currency})`} htmlFor="sip-monthly" error={errors.monthly} required>
                <Input
                  id="sip-monthly"
                  type="number"
                  inputMode="decimal"
                  min="1"
                  step="100"
                  value={inputs.monthly}
                  onChange={(event) => set('monthly', event.target.value)}
                />
              </Field>
              <Field label="Expected annual return (%)" htmlFor="sip-return" error={errors.annualReturn} required hint="Long-term equity SIPs are often modelled around 10–12%, but returns are never guaranteed.">
                <Input
                  id="sip-return"
                  type="number"
                  inputMode="decimal"
                  min={LIMITS.sipReturn.min}
                  max={LIMITS.sipReturn.max}
                  step="0.5"
                  value={inputs.annualReturn}
                  onChange={(event) => set('annualReturn', event.target.value)}
                />
              </Field>
              <Field label="Investment duration (years)" htmlFor="sip-years" error={errors.years} required hint={`Between ${LIMITS.sipYears.min} and ${LIMITS.sipYears.max} years.`}>
                <Input
                  id="sip-years"
                  type="number"
                  inputMode="numeric"
                  min={LIMITS.sipYears.min}
                  max={LIMITS.sipYears.max}
                  step="1"
                  value={inputs.years}
                  onChange={(event) => set('years', event.target.value)}
                />
              </Field>
              <Field label="Annual step-up (%)" htmlFor="sip-stepup" error={errors.stepUp} optional hint="Raise your SIP by this percentage each year as income grows.">
                <Input
                  id="sip-stepup"
                  type="number"
                  inputMode="decimal"
                  min={LIMITS.sipStepUp.min}
                  max={LIMITS.sipStepUp.max}
                  step="1"
                  placeholder="0"
                  value={inputs.stepUp}
                  onChange={(event) => set('stepUp', event.target.value)}
                />
              </Field>
              <Field label="Start date" htmlFor="sip-start" error={errors.startDate} required className="span-2" hint="Used for the month-by-month schedule. Projections don’t account for market ups and downs.">
                <Input
                  id="sip-start"
                  type="date"
                  value={inputs.startDate}
                  onChange={(event) => set('startDate', event.target.value)}
                />
              </Field>
            </FormGrid>

            <FormActions>
              {activePlan ? (
                <>
                  <Button variant="primary" icon={<Save size={16} />} onClick={updateActivePlan}>
                    Update “{activePlan.name.length > 22 ? `${activePlan.name.slice(0, 21)}…` : activePlan.name}”
                  </Button>
                  <Button variant="secondary" icon={<Plus size={16} />} onClick={openSaveAsNew}>
                    Save as new plan
                  </Button>
                </>
              ) : (
                <Button variant="primary" icon={<Save size={16} />} onClick={openSaveAsNew}>
                  Save this plan
                </Button>
              )}
              {activePlan && (
                <Button variant="ghost" size="sm" icon={<Play size={14} />} onClick={() => setActivePlanId(null)}>
                  Detach from calculator
                </Button>
              )}
            </FormActions>
          </div>

          <div className="sip-result-panel" aria-live="polite">
            <div className="sip-result-head">
              <span className="sip-result-kicker">{activePlan ? 'Saved plan loaded' : 'Live estimate'}</span>
              <h3>{projectionTitle}</h3>
              <p>
                {money(parsed.monthlyInvestment)}/month for {parsed.years} year{parsed.years === 1 ? '' : 's'}
                {parsed.stepUpPct > 0 ? ` with a ${parsed.stepUpPct}% yearly step-up` : ''} at {parsed.annualReturn}% p.a.
              </p>
            </div>
            <div className="sip-result-tiles">
              <div className="sip-tile">
                <span>Total invested</span>
                <strong>{money(result.invested)}</strong>
              </div>
              <div className="sip-tile sip-tile-accent">
                <span>Estimated returns</span>
                <strong>{money(result.returns)}</strong>
              </div>
              <div className="sip-tile sip-tile-primary">
                <span>Estimated maturity value</span>
                <strong>{money(result.maturity)}</strong>
              </div>
              <div className="sip-tile">
                <span>Wealth multiple</span>
                <strong>{result.invested > 0 ? `${result.multiple.toFixed(2)}×` : '—'}</strong>
              </div>
            </div>
            <div className="sip-result-foot">
              <span><Sparkles size={14} aria-hidden="true" /> Returns add {pct(result.returnPct)} on top of what you invest over {parsed.years} year{parsed.years === 1 ? '' : 's'}.</span>
            </div>
          </div>
        </div>
      </Card>

      <InfoNote tone="warning" title="Estimates only — not investment advice">
        These projections assume your contribution is invested at the start of every month and grows at a constant monthly
        rate equal to {parsed.annualReturn}% a year. Real markets rise and fall, fees and taxes reduce returns, and actual
        results will differ. Use this calculator to compare scenarios, not as a promise of future wealth.
      </InfoNote>

      <div className="stat-grid stat-grid-4">
        <StatCard label="You invest" value={money(result.invested)} tone="info" icon={<Wallet size={18} />} hint={`${result.months} monthly contribution${result.months === 1 ? '' : 's'}`} />
        <StatCard label="Estimated returns" value={money(result.returns)} tone="success" icon={<TrendingUp size={18} />} hint={`${pct(result.returnPct)} over invested amount`} />
        <StatCard label="Estimated maturity" value={money(result.maturity)} tone="primary" icon={<ChartLine size={18} />} hint={`By ${formatDate(result.monthly[result.monthly.length - 1]?.date ?? parsed.startDate, state.settings.locale, { month: 'short', year: 'numeric' })}`} />
        <StatCard label="Step-up effect" value={parsed.stepUpPct > 0 ? `${parsed.stepUpPct}% / year` : 'None'} tone="accent" icon={<Sparkles size={18} />} hint={parsed.stepUpPct > 0 ? 'Contribution rises each 12 months' : 'Add a step-up to accelerate growth'} />
      </div>

      <div className="dash-grid dash-grid-sip">
        <Card className="chart-card">
          <SectionTitle
            title="Growth projection"
            subtitle="Estimated value compared with the money you put in"
          />
          <LineAreaChart
            ariaLabel="Estimated SIP value compared with total invested by year"
            labels={chartLabels}
            series={[
              { name: 'Estimated value', color: 'var(--chart-1)', values: valueSeries, fill: true },
              { name: 'Total invested', color: 'var(--chart-4)', values: investedSeries, dashed: true },
            ]}
            formatValue={(value) => money(value)}
            formatAxis={compact}
            height={290}
            emptyMessage="Enter a monthly investment to see the growth curve."
          />
        </Card>

        <Card className="saved-plans-card">
          <SectionTitle
            title="Saved plans"
            subtitle={state.sipPlans.length > 0 ? `${state.sipPlans.length} plan${state.sipPlans.length === 1 ? '' : 's'} tracked` : 'Compare scenarios side by side'}
            action={
              state.sipPlans.length > 3 ? (
                <div className="input-with-icon saved-plans-search">
                  <Search size={14} aria-hidden="true" />
                  <Input
                    type="search"
                    placeholder="Search plans"
                    aria-label="Search saved SIP plans"
                    value={planSearch}
                    onChange={(event) => setPlanSearch(event.target.value)}
                  />
                </div>
              ) : undefined
            }
          />
          {state.sipPlans.length === 0 ? (
            <EmptyState
              compact
              icon={<ChartLine size={22} />}
              title="No saved plans yet"
              description="Tune the calculator on the left, then choose “Save this plan” to track it here and compare scenarios."
            />
          ) : filteredPlans.length === 0 ? (
            <EmptyState compact icon={<Search size={22} />} title="No plans match" description="Try a different name." />
          ) : (
            <ul className="saved-plan-list">
              {filteredPlans.map((plan) => {
                const planResult = calculateSip({ ...plan, startDate: plan.startDate ?? today }, today);
                const isActive = plan.id === activePlanId;
                return (
                  <li key={plan.id} className={`saved-plan ${isActive ? 'is-active' : ''}`}>
                    <div className="saved-plan-head">
                      <div>
                        <strong>{plan.name}</strong>
                        <div className="saved-plan-meta">
                          <span>{money(plan.monthlyInvestment)}/mo</span>
                          <span>{plan.annualReturn}% p.a.</span>
                          <span>{plan.years} yr</span>
                          {plan.stepUpPct > 0 && <span>{plan.stepUpPct}% step-up</span>}
                          {isActive && <Badge tone="primary">In calculator</Badge>}
                          {plan.isDemo && <Badge tone="neutral" className="sample-chip">Sample</Badge>}
                        </div>
                      </div>
                      <div className="row-actions">
                        <IconButton label={`Open ${plan.name} in calculator`} size="sm" onClick={() => openPlan(plan)}>
                          <Pencil size={15} />
                        </IconButton>
                        <IconButton label={`Delete ${plan.name}`} size="sm" onClick={() => void onDeletePlan(plan)}>
                          <Trash2 size={15} />
                        </IconButton>
                      </div>
                    </div>
                    <div className="saved-plan-figures">
                      <div><span>Invested</span><strong>{money(planResult.invested)}</strong></div>
                      <div><span>Returns</span><strong className="amount-in">{money(planResult.returns)}</strong></div>
                      <div><span>Maturity</span><strong>{money(planResult.maturity)}</strong></div>
                    </div>
                    <Button variant="soft" size="sm" icon={<Play size={14} />} onClick={() => openPlan(plan)} fullWidth>
                      Open in calculator
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>

      <Card className="table-card sip-table-card">
        <div className="table-card-head sip-table-head">
          <SectionTitle title="Projection schedule" subtitle="Switch between yearly totals and the full month-by-month path." />
          <div className="sip-table-controls">
            <Tabs<TableTab>
              ariaLabel="Projection view"
              value={tableTab}
              onChange={setTableTab}
              options={[
                { value: 'yearly', label: 'Yearly', count: result.yearly.length },
                { value: 'monthly', label: 'Monthly', count: result.monthly.length },
              ]}
            />
            <Button variant="secondary" size="sm" icon={<Download size={15} />} onClick={onExportProjection}>
              Export projection
            </Button>
          </div>
        </div>

        {tableTab === 'yearly' ? (
          <div
            className="table-scroll sip-table-scroll"
            role="tabpanel"
            id="panel-projection-view-yearly"
            aria-labelledby="tab-projection-view-yearly"
            tabIndex={0}
          >
            <table className="data-table">
              <caption className="sr-only">Yearly SIP projection</caption>
              <thead>
                <tr>
                  <th scope="col">Year</th>
                  <th scope="col">Calendar year</th>
                  <th scope="col" className="num">Invested</th>
                  <th scope="col" className="num">Estimated returns</th>
                  <th scope="col" className="num">Estimated value</th>
                  <th scope="col" className="num">Returns share</th>
                </tr>
              </thead>
              <tbody>
                {result.yearly.map((row) => (
                  <tr key={row.year}>
                    <td data-label="Year"><strong>Year {row.year}</strong></td>
                    <td data-label="Calendar year">{Number(parsed.startDate.slice(0, 4)) + row.year - 1}</td>
                    <td className="num" data-label="Invested">{money(row.invested)}</td>
                    <td className="num amount-in" data-label="Estimated returns">{money(row.returns)}</td>
                    <td className="num" data-label="Estimated value"><strong>{money(row.value)}</strong></td>
                    <td className="num" data-label="Returns share">{row.value > 0 ? pct(row.returns / row.value) : '0%'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div
            className="table-scroll sip-table-scroll"
            role="tabpanel"
            id="panel-projection-view-monthly"
            aria-labelledby="tab-projection-view-monthly"
            tabIndex={0}
          >
            <table className="data-table">
              <caption className="sr-only">Month-by-month SIP projection</caption>
              <thead>
                <tr>
                  <th scope="col">Month</th>
                  <th scope="col">Date</th>
                  <th scope="col" className="num">Contribution</th>
                  <th scope="col" className="num">Total invested</th>
                  <th scope="col" className="num">Estimated returns</th>
                  <th scope="col" className="num">Estimated value</th>
                </tr>
              </thead>
              <tbody>
                {result.monthly.map((row) => (
                  <tr key={row.month}>
                    <td data-label="Month">{row.month}</td>
                    <td className="nowrap" data-label="Date">{formatDate(row.date, state.settings.locale, { month: 'short', year: 'numeric' })}</td>
                    <td className="num" data-label="Contribution">{money(row.contribution)}</td>
                    <td className="num" data-label="Total invested">{money(row.invested)}</td>
                    <td className="num amount-in" data-label="Estimated returns">{money(row.returns)}</td>
                    <td className="num" data-label="Estimated value"><strong>{money(row.value)}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="table-foot-note">
          <Info size={14} aria-hidden="true" /> Values are estimates after each month’s contribution and assumed growth.
          Monthly compounding at {parsed.annualReturn}% annual return is a simplification, not a forecast.
        </p>
      </Card>

      <Modal
        open={saveOpen}
        onClose={() => setSaveOpen(false)}
        title={activePlan ? 'Save as a new plan' : 'Save this SIP plan'}
        description="Saved plans appear in the Saved plans list so you can reopen, compare and export them."
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setSaveOpen(false)}>Cancel</Button>
            <Button variant="primary" type="submit" form="sip-save-form" icon={<Save size={15} />}>
              Save plan
            </Button>
          </>
        }
      >
        <form id="sip-save-form" onSubmit={onSaveNew} noValidate className="stack-md">
          <Field label="Plan name" htmlFor="sip-plan-name" error={planNameError ?? undefined} required hint="For example: Retirement SIP, Child education, House down payment.">
            <Input
              id="sip-plan-name"
              value={planName}
              maxLength={60}
              onChange={(event) => {
                setPlanName(event.target.value);
                if (planNameError) setPlanNameError(null);
              }}
              data-autofocus
            />
          </Field>
          <div className="save-summary">
            <div><span>Monthly investment</span><strong>{money(parsed.monthlyInvestment)}</strong></div>
            <div><span>Expected return</span><strong>{parsed.annualReturn}% p.a.</strong></div>
            <div><span>Duration</span><strong>{parsed.years} year{parsed.years === 1 ? '' : 's'}</strong></div>
            <div><span>Annual step-up</span><strong>{parsed.stepUpPct}%</strong></div>
            <div><span>Estimated maturity</span><strong>{money(result.maturity)}</strong></div>
            <div><span>Total invested</span><strong>{money(result.invested)}</strong></div>
          </div>
        </form>
      </Modal>
    </div>
  );
}
