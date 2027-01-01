import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, DatabaseBackup, Sparkles, Sprout } from 'lucide-react';
import { useBloom } from '../store/BloomProvider';
import { CURRENCIES, THEMES } from '../lib/constants';
import {
  isLegacyPromptDismissed,
  dismissLegacyPrompt,
  readLegacyData,
  summarizeLegacy,
} from '../lib/legacy';
import { BloomMark } from './Logo';
import { Button, Field, FormGrid, InfoNote, Input, Modal, Select, cx } from './ui';

const CURRENCY_LOCALE: Record<string, string> = {
  INR: 'en-IN',
  USD: 'en-US',
  EUR: 'en-GB',
  GBP: 'en-GB',
  AED: 'en-US',
  AUD: 'en-AU',
  CAD: 'en-US',
  SGD: 'en-SG',
};

/* ------------------------------------------------------------------ */
/* Welcome / onboarding                                                */
/* ------------------------------------------------------------------ */

export function OnboardingModal() {
  const { state, update, loadSampleData, mode } = useBloom();
  const visible = !state.settings.onboardingDone;
  const [step, setStep] = useState(1);
  const [name, setName] = useState(state.displayName);
  const [currency, setCurrency] = useState(state.settings.currency);
  const [locale, setLocale] = useState(state.settings.locale);
  const [theme, setTheme] = useState(state.settings.theme);

  // Reset local form if the prompt reopens for a different workspace.
  useEffect(() => {
    if (visible) {
      setName(state.displayName);
      setCurrency(state.settings.currency);
      setLocale(state.settings.locale);
      setTheme(state.settings.theme);
      setStep(1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const applyBasics = () => {
    update((current) => ({
      ...current,
      displayName: name.trim(),
      settings: { ...current.settings, currency, locale, theme },
    }));
  };

  const next = () => {
    if (step === 1) applyBasics();
    setStep((value) => Math.min(2, value + 1));
  };

  const finish = (withSample: boolean) => {
    update((current) => ({
      ...current,
      displayName: name.trim() || current.displayName,
      settings: {
        ...current.settings,
        currency,
        locale,
        theme,
        onboardingDone: true,
      },
    }));
    if (withSample) {
      // update() writes the ref synchronously, so loadSampleData sees the latest document.
      window.setTimeout(() => loadSampleData(), 0);
    }
  };

  return (
    <Modal
      open={visible}
      title={step === 1 ? 'Welcome to Bloom' : 'How would you like to begin?'}
      description={step === 1 ? 'A few quick choices to make Bloom feel like yours.' : 'You can switch or remove sample data at any time.'}
      size="lg"
      preventClose
      className="onboarding-modal"
      footer={
        step === 1 ? (
          <>
            <span className="modal-foot-note">Step 1 of 2</span>
            <Button variant="primary" iconAfter={<ArrowRight size={16} />} onClick={next}>
              Continue
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" icon={<ArrowLeft size={16} />} onClick={() => setStep(1)}>
              Back
            </Button>
            <div className="modal-foot-right">
              <Button variant="secondary" icon={<Sprout size={16} />} onClick={() => finish(false)}>
                Start fresh
              </Button>
              <Button variant="primary" icon={<Sparkles size={16} />} onClick={() => finish(true)}>
                Explore with sample data
              </Button>
            </div>
          </>
        )
      }
    >
      {step === 1 ? (
        <div className="onboarding">
          <div className="onboarding-hero">
            <BloomMark size={52} />
            <div>
              <p>
                Hi{name.trim() ? `, ${name.trim().split(/\s+/)[0]}` : ''}! Bloom is your private money workspace — budgets,
                bills, savings goals, investments and cover, all in one calm place.
              </p>
              <p className="onboarding-hero-sub">
                {mode === 'device'
                  ? 'This is a device-only preview: your data stays in this browser and never leaves this device.'
                  : 'Your workspace is tied to your account and protected by row-level security in your own Supabase project.'}
              </p>
            </div>
          </div>

          <FormGrid cols={2}>
            <Field label="What should we call you?" htmlFor="onboard-name" hint="Used for greetings on your dashboard.">
              <Input
                id="onboard-name"
                value={name}
                maxLength={60}
                placeholder="e.g. Priya"
                onChange={(event) => setName(event.target.value)}
                data-autofocus
              />
            </Field>
            <Field label="Display currency" htmlFor="onboard-currency" hint="You can change this anytime in Settings.">
              <Select
                id="onboard-currency"
                value={currency}
                onChange={(event) => {
                  const nextCurrency = event.target.value;
                  setCurrency(nextCurrency);
                  const suggested = CURRENCY_LOCALE[nextCurrency];
                  if (suggested) setLocale(suggested);
                }}
              >
                {CURRENCIES.map((item) => (
                  <option key={item.code} value={item.code}>{item.label}</option>
                ))}
              </Select>
            </Field>
          </FormGrid>

          <Field label="Number format" htmlFor="onboard-locale" hint="Controls digit grouping, like 1,00,000 or 100,000.">
            <Select id="onboard-locale" value={locale} onChange={(event) => setLocale(event.target.value)}>
              {Array.from(new Set([locale, ...Object.values(CURRENCY_LOCALE)])).map((code) => (
                <option key={code} value={code}>{code}</option>
              ))}
            </Select>
          </Field>

          <Field label="Pick a theme" hint="Five palettes to match your mood. Switch anytime from the top bar.">
            <div className="theme-grid theme-grid-sm" role="radiogroup" aria-label="Theme">
              {THEMES.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  role="radio"
                  aria-checked={theme === item.value}
                  className={cx('theme-card theme-card-sm', theme === item.value && 'is-active')}
                  onClick={() => setTheme(item.value)}
                >
                  <span
                    className="theme-preview"
                    style={{ background: `linear-gradient(135deg, ${item.colors[0]}, ${item.colors[3]})` }}
                    aria-hidden="true"
                  >
                    <span style={{ background: item.colors[2] }} />
                  </span>
                  <span className="theme-card-name">{item.label}</span>
                </button>
              ))}
            </div>
          </Field>
        </div>
      ) : (
        <div className="onboarding">
          <div className="start-choices" role="radiogroup" aria-label="Starting point">
            <button type="button" className="start-choice" onClick={() => finish(false)}>
              <span className="start-choice-icon"><Sprout size={22} aria-hidden="true" /></span>
              <span className="start-choice-text">
                <strong>Start fresh</strong>
                <span>Begin with a clean, empty workspace and add your own numbers. Everything is optional — add what helps.</span>
              </span>
              <ArrowRight size={18} aria-hidden="true" />
            </button>
            <button type="button" className="start-choice start-choice-featured" onClick={() => finish(true)}>
              <span className="start-choice-icon"><Sparkles size={22} aria-hidden="true" /></span>
              <span className="start-choice-text">
                <strong>Explore with sample data</strong>
                <span>A realistic household plan with budgets, bills, goals, SIPs, a policy and an emergency fund. Every sample record is tagged, so removal later leaves your own entries untouched.</span>
              </span>
              <ArrowRight size={18} aria-hidden="true" />
            </button>
          </div>
          <InfoNote tone="info" title="Nothing is locked in">
            You can load or remove sample data anytime from Settings → Preferences. Bloom never guesses your real finances.
          </InfoNote>
        </div>
      )}
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Legacy Bloom data prompt                                            */
/* ------------------------------------------------------------------ */

export function LegacyPrompt() {
  const { state, mode, user, importLegacy } = useBloom();
  const [hidden, setHidden] = useState(false);
  const [importing, setImporting] = useState(false);
  const scope = mode === 'device' ? 'device' : user?.id ?? 'signed-out';

  const legacy = useMemo(() => readLegacyData(), [hidden, scope, state.settings.onboardingDone]);
  const summary = useMemo(() => (legacy ? summarizeLegacy(legacy) : null), [legacy]);

  useEffect(() => {
    setHidden(false);
  }, [scope]);

  if (!legacy || !summary || hidden) return null;
  if (!state.settings.onboardingDone) return null;
  if (mode !== 'device' && mode !== 'cloud') return null;
  if (summary.total <= 0) return null;
  if (isLegacyPromptDismissed(scope)) return null;

  const rows: { label: string; count: number }[] = [
    { label: 'Transactions', count: summary.transactions },
    { label: 'Monthly budgets', count: summary.budgets },
    { label: 'Bills', count: summary.bills },
    { label: 'Subscriptions', count: summary.subscriptions },
    { label: 'Savings goals', count: summary.goals },
    { label: 'Debts', count: summary.debts },
    { label: 'Cash envelopes', count: summary.envelopes },
    { label: 'Accounts', count: summary.accounts },
    { label: 'Paychecks', count: summary.paychecks },
  ].filter((row) => row.count > 0);

  const onImport = () => {
    setImporting(true);
    try {
      importLegacy();
    } finally {
      setImporting(false);
      setHidden(true);
    }
  };

  const onDismiss = () => {
    dismissLegacyPrompt(scope);
    setHidden(true);
  };

  return (
    <Modal
      open
      title="Your original Bloom data is still here"
      description="We found records saved by the earlier single-file Bloom demo in this browser."
      size="md"
      onClose={onDismiss}
      footer={
        <>
          <Button variant="ghost" onClick={onDismiss} disabled={importing}>
            Not now
          </Button>
          <Button variant="primary" icon={<DatabaseBackup size={16} />} onClick={onImport} loading={importing}>
            Import {summary.total} record{summary.total === 1 ? '' : 's'}
          </Button>
        </>
      }
    >
      <div className="legacy-prompt">
        <InfoNote tone="success" title="Safe, read-only migration">
          Bloom copies these records into your workspace and <strong>never deletes or changes the old data</strong>. Running
          the import again skips anything already copied ({legacy.currency ? `old currency: ${legacy.currency}` : null}
          {legacy.currency && legacy.locale ? ', ' : null}
          {legacy.locale ? `locale: ${legacy.locale}` : null}
          {!legacy.currency && !legacy.locale ? 'records are matched by a stable fingerprint' : ''}).
        </InfoNote>
        <ul className="legacy-list">
          {rows.map((row) => (
            <li key={row.label}>
              <span>{row.label}</span>
              <strong>{row.count}</strong>
            </li>
          ))}
        </ul>
        <p className="legacy-amount-note">
          {mode === 'cloud'
            ? `Imported records will sync to your cloud workspace. Amounts use your workspace currency (${state.settings.currency}) and are not converted${legacy.currency && legacy.currency !== state.settings.currency ? ` — your old data was in ${legacy.currency}, so review amounts after importing` : ''}.`
            : 'Imported records are saved in this browser only while you use device preview.'}
        </p>
      </div>
    </Modal>
  );
}


