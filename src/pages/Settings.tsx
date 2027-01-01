import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Bell,
  BellRing,
  Check,
  CircleAlert,
  Cloud,
  CloudOff,
  DatabaseBackup,
  Download,
  FileJson,
  History,
  Info,
  KeyRound,
  LogOut,
  Mail,
  Palette,
  ReceiptText,
  RefreshCw,
  Send,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  TriangleAlert,
  Upload,
  UserRound,
} from 'lucide-react';
import type { BloomState, DebtStrategy, NotificationItem } from '../types';
import type { RecordCounts } from '../lib/state';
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
  SectionTitle,
  SegmentedControl,
  Select,
  Switch,
  Tabs,
  cx,
} from '../components/ui';
import { CURRENCIES, LIMITS, LOCALES, THEMES } from '../lib/constants';
import { formatDate, formatDateTime, todayISO } from '../lib/dates';
import { formatMoney, initials } from '../lib/format';
import {
  backupFilename,
  parseBackupFile,
  serializeBackup,
  summarizeState,
  type BackupSummary,
  type RestoreParseResult,
} from '../lib/backup';
import { downloadJson } from '../lib/csv';
import { demoRecordCount } from '../lib/demo';
import { readLegacyData, summarizeLegacy } from '../lib/legacy';

type SettingsTab = 'appearance' | 'preferences' | 'notifications' | 'data' | 'account';
type HistoryFilter = 'all' | 'unread';
type RestoreOk = Extract<RestoreParseResult, { ok: true }>;

const SETTINGS_TABS: SettingsTab[] = ['appearance', 'preferences', 'notifications', 'data', 'account'];

function normalizeSection(section?: string): SettingsTab {
  return SETTINGS_TABS.includes(section as SettingsTab) ? (section as SettingsTab) : 'preferences';
}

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

const NOTIFICATION_LABEL: Record<NotificationItem['kind'], string> = {
  'bill-due': 'Bill reminder',
  'bill-today': 'Bill due today',
  'bill-overdue': 'Bill overdue',
  'premium-due': 'Premium reminder',
  'renewal-due': 'Renewal reminder',
  test: 'Test alert',
  system: 'System',
};

function notificationIcon(kind: NotificationItem['kind']) {
  switch (kind) {
    case 'bill-overdue':
      return CircleAlert;
    case 'bill-due':
    case 'bill-today':
      return ReceiptText;
    case 'premium-due':
    case 'renewal-due':
      return ShieldCheck;
    case 'test':
      return BellRing;
    default:
      return Info;
  }
}

interface PrefDraft {
  name: string;
  currency: string;
  locale: string;
  monthlyIncome: string;
  debtStrategy: DebtStrategy;
}

function draftFromState(state: BloomState): PrefDraft {
  return {
    name: state.displayName,
    currency: state.settings.currency,
    locale: state.settings.locale,
    monthlyIncome: state.settings.monthlyIncome > 0 ? String(state.settings.monthlyIncome) : '',
    debtStrategy: state.settings.debtStrategy,
  };
}

const SUMMARY_ROWS: { key: keyof RecordCounts; label: string }[] = [
  { key: 'transactions', label: 'Transactions' },
  { key: 'budgets', label: 'Monthly budgets' },
  { key: 'envelopes', label: 'Cash envelopes' },
  { key: 'paychecks', label: 'Paychecks' },
  { key: 'bills', label: 'Bills' },
  { key: 'goals', label: 'Savings goals' },
  { key: 'debts', label: 'Debts' },
  { key: 'accounts', label: 'Accounts' },
  { key: 'sipPlans', label: 'SIP plans' },
  { key: 'policies', label: 'Insurance policies' },
  { key: 'emergencyTransactions', label: 'Emergency fund entries' },
];

export function SettingsPage({ section }: { section?: string }) {
  const {
    state,
    update,
    mode,
    user,
    phase,
    config,
    syncStatus,
    toast,
    confirm,
    retrySync,
    signOut,
    exitDevicePreview,
    requestPasswordReset,
    loadSampleData,
    removeSampleData,
    importLegacy,
    restoreState,
    eraseAllData,
    browserPermission,
    enableBrowserAlerts,
    disableBrowserAlerts,
    pushSupport,
    pushActive,
    pushBusy,
    enablePushAlerts,
    disablePushAlerts,
    sendTestAlert,
    markNotificationRead,
    markAllNotificationsRead,
    deleteNotification,
    clearNotificationHistory,
  } = useBloom();
  const { money } = useFormat();
  const locale = state.settings.locale;
  const today = todayISO();

  const [tab, setTab] = useState<SettingsTab>(() => normalizeSection(section));
  useEffect(() => {
    if (section && SETTINGS_TABS.includes(section as SettingsTab)) setTab(section as SettingsTab);
  }, [section]);

  /* ------------------------------ preferences ----------------------------- */

  const [pref, setPref] = useState<PrefDraft>(() => draftFromState(state));
  const [prefErrors, setPrefErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    setPref(draftFromState(state));
    setPrefErrors({});
    // Only reset the draft when the saved preference values themselves change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    state.displayName,
    state.settings.currency,
    state.settings.locale,
    state.settings.monthlyIncome,
    state.settings.debtStrategy,
  ]);

  const prefDirty =
    pref.name !== state.displayName ||
    pref.currency !== state.settings.currency ||
    pref.locale !== state.settings.locale ||
    pref.debtStrategy !== state.settings.debtStrategy ||
    pref.monthlyIncome.trim() !== (state.settings.monthlyIncome > 0 ? String(state.settings.monthlyIncome) : '');

  const onCurrencyChange = (nextCurrency: string) => {
    const previousSuggested = CURRENCY_LOCALE[pref.currency];
    const nextSuggested = CURRENCY_LOCALE[nextCurrency];
    setPref((current) => ({
      ...current,
      currency: nextCurrency,
      locale:
        nextSuggested && current.locale === previousSuggested ? nextSuggested : current.locale,
    }));
  };

  const onSubmitPreferences = (event: FormEvent) => {
    event.preventDefault();
    const nextErrors: Record<string, string> = {};
    const incomeRaw = pref.monthlyIncome.trim();
    const income = incomeRaw === '' ? 0 : Number(incomeRaw);
    if (incomeRaw !== '' && (!Number.isFinite(income) || income < 0)) {
      nextErrors.monthlyIncome = 'Enter zero or a positive amount, or leave it blank.';
    } else if (income > LIMITS.amountMax) {
      nextErrors.monthlyIncome = 'That amount is too large for Bloom to track.';
    }
    setPrefErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    update((current) => ({
      ...current,
      displayName: pref.name.trim().slice(0, 60),
      settings: {
        ...current.settings,
        currency: pref.currency,
        locale: pref.locale,
        monthlyIncome: Math.round(Math.min(income, LIMITS.amountMax) * 100) / 100,
        debtStrategy: pref.debtStrategy,
      },
    }));
    toast('Preferences saved.');
  };

  /* --------------------------------- theme -------------------------------- */

  const onPickTheme = (theme: BloomState['settings']['theme']) => {
    update((current) => ({ ...current, settings: { ...current.settings, theme } }));
  };

  /* ------------------------------ sample data ----------------------------- */

  const demoCount = demoRecordCount(state);

  const onRemoveSample = async () => {
    const ok = await confirm({
      title: 'Remove sample data?',
      message:
        'Every sample record is removed. Anything you added or edited yourself stays, along with your theme and preferences.',
      confirmLabel: 'Remove sample data',
      tone: 'danger',
    });
    if (ok) removeSampleData();
  };

  /* ------------------------------ notifications --------------------------- */

  const [leadDraft, setLeadDraft] = useState(String(state.notificationSettings.leadDays));
  useEffect(() => {
    setLeadDraft(String(state.notificationSettings.leadDays));
  }, [state.notificationSettings.leadDays]);

  const updateNotificationSettings = (patch: Partial<BloomState['notificationSettings']>) => {
    update((current) => ({
      ...current,
      notificationSettings: { ...current.notificationSettings, ...patch },
    }));
  };

  const commitLeadDays = (raw: string) => {
    const parsed = Number(raw);
    if (raw.trim() === '' || !Number.isFinite(parsed)) {
      setLeadDraft(String(state.notificationSettings.leadDays));
      return;
    }
    const clamped = Math.min(LIMITS.leadDays.max, Math.max(LIMITS.leadDays.min, Math.round(parsed)));
    setLeadDraft(String(clamped));
    if (clamped !== state.notificationSettings.leadDays) updateNotificationSettings({ leadDays: clamped });
  };

  const onLeadInput = (value: string) => {
    setLeadDraft(value);
    if (/^\d{1,2}$/.test(value)) {
      const parsed = Number(value);
      if (parsed >= LIMITS.leadDays.min && parsed <= LIMITS.leadDays.max && parsed !== state.notificationSettings.leadDays) {
        updateNotificationSettings({ leadDays: parsed });
      }
    }
  };

  const [testBusy, setTestBusy] = useState(false);
  const onSendTest = async () => {
    setTestBusy(true);
    try {
      await sendTestAlert();
    } finally {
      setTestBusy(false);
    }
  };

  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>('all');
  const unreadCount = state.notifications.filter((item) => !item.read).length;
  const historyItems = useMemo(
    () => (historyFilter === 'unread' ? state.notifications.filter((item) => !item.read) : state.notifications),
    [state.notifications, historyFilter],
  );

  const onClearHistory = async () => {
    const ok = await confirm({
      title: 'Clear notification history?',
      message:
        'This removes the alerts listed here. Reminders that were already delivered stay remembered and will not appear again.',
      confirmLabel: 'Clear history',
      tone: 'danger',
    });
    if (ok) clearNotificationHistory();
  };

  const browserSupported = browserPermission !== 'unsupported';
  const browserOn = browserSupported && browserPermission === 'granted' && state.notificationSettings.browserEnabled;
  const pushOn = pushActive && pushSupport.supported && mode === 'cloud';

  /* ---------------------------------- data -------------------------------- */

  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [pendingRestore, setPendingRestore] = useState<RestoreOk | null>(null);
  const [erasing, setErasing] = useState(false);
  const [legacyTick, setLegacyTick] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const summary = useMemo(() => summarizeState(state), [state]);
  const pendingSummary = useMemo(() => (pendingRestore ? summarizeState(pendingRestore.state) : null), [pendingRestore]);
  const legacy = useMemo(() => {
    // legacyTick re-reads the untouched original Bloom storage after a manual import.
    void legacyTick;
    return readLegacyData();
  }, [legacyTick, state.settings.onboardingDone]);
  const legacySummary = useMemo(() => (legacy ? summarizeLegacy(legacy) : null), [legacy]);

  const onDownloadBackup = () => {
    const ok = downloadJson(backupFilename(today), serializeBackup(state));
    toast(
      ok
        ? `Backup downloaded with ${summary.total} record${summary.total === 1 ? '' : 's'}. Keep it somewhere safe.`
        : 'Your browser blocked the download. Allow downloads for this site and try again.',
      ok ? 'success' : 'error',
    );
  };

  const onPickBackupFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setRestoreError(null);
    if (file.size > 15 * 1024 * 1024) {
      setRestoreError('That file is larger than 15 MB. Choose a Bloom backup (.json) exported from Settings.');
      return;
    }
    try {
      const text = await file.text();
      const result = parseBackupFile(text, today);
      if (!result.ok) {
        setPendingRestore(null);
        setRestoreError(result.error);
        return;
      }
      setPendingRestore(result);
    } catch {
      setPendingRestore(null);
      setRestoreError('Bloom couldn’t read that file. Choose a Bloom backup (.json) and try again.');
    }
  };

  const onConfirmRestore = async () => {
    if (!pendingRestore || !pendingSummary) return;
    const target = pendingRestore;
    const ok = await confirm({
      title: 'Replace this workspace with the backup?',
      message: (
        <>
          All <strong>{summary.total}</strong> record{summary.total === 1 ? '' : 's'} currently in this workspace will be
          replaced by the <strong>{pendingSummary.total}</strong> record{pendingSummary.total === 1 ? '' : 's'} from the
          backup. This cannot be undone — download a backup of your current data first if you’re unsure.
        </>
      ),
      confirmLabel: 'Replace & restore',
      tone: 'danger',
    });
    if (!ok) return;
    restoreState(target.state);
    setPendingRestore(null);
    setRestoreError(null);
  };

  const onImportLegacy = () => {
    importLegacy();
    setLegacyTick((value) => value + 1);
  };

  const onEraseAll = async () => {
    const first = await confirm({
      title: 'Erase all workspace data?',
      message: (
        <>
          This removes every transaction, budget, bill, goal, plan, policy, emergency entry, notification and preference
          in this workspace. <strong>It cannot be undone.</strong> Download a backup first if you might need your records.
        </>
      ),
      confirmLabel: 'Continue',
      tone: 'danger',
    });
    if (!first) return;
    const second = await confirm({
      title: mode === 'cloud' ? 'Permanently erase your cloud data?' : 'Permanently erase this browser’s preview data?',
      message:
        mode === 'cloud'
          ? 'Your Bloom records and synced devices’ push subscriptions will be deleted from Supabase. Your sign-in and email stay, and the workspace starts empty. This is your last chance to cancel.'
          : 'Every preview record saved in this browser will be deleted and the preview starts empty. This is your last chance to cancel.',
      confirmLabel: 'Erase everything',
      tone: 'danger',
    });
    if (!second) return;
    setErasing(true);
    try {
      const result = await eraseAllData();
      if (!result.ok) toast(result.error, 'error');
    } finally {
      setErasing(false);
    }
  };

  /* --------------------------------- account ------------------------------ */

  const [syncing, setSyncing] = useState(false);
  const onSyncNow = async () => {
    setSyncing(true);
    try {
      const ok = await retrySync();
      toast(
        ok ? 'Sync complete. Everything is saved to your workspace.' : 'Still unable to sync. Check your connection and try again.',
        ok ? 'success' : 'error',
      );
    } finally {
      setSyncing(false);
    }
  };

  const [resetBusy, setResetBusy] = useState(false);
  const onSendPasswordReset = async () => {
    if (!user?.email) return;
    setResetBusy(true);
    try {
      const result = await requestPasswordReset(user.email);
      if (result.ok) {
        toast(`Password reset link sent to ${user.email}. Open it in this browser to choose a new password.`, 'success');
      } else {
        toast(result.error ?? 'Unable to send the reset email.', 'error');
      }
    } finally {
      setResetBusy(false);
    }
  };

  const [signOutBusy, setSignOutBusy] = useState(false);
  const onSignOut = async () => {
    setSignOutBusy(true);
    try {
      await signOut();
    } finally {
      setSignOutBusy(false);
    }
  };

  const displayName =
    state.displayName.trim() || (user?.email ? user.email.split('@')[0] : mode === 'device' ? 'Preview guest' : 'Friend');
  const memberSince = user?.created_at ? formatDate(user.created_at.slice(0, 10), locale, { month: 'long', year: 'numeric' }) : null;
  const syncTone: 'success' | 'warning' | 'danger' | 'neutral' =
    syncStatus.status === 'synced'
      ? 'success'
      : syncStatus.status === 'saving' || syncStatus.status === 'idle'
        ? 'warning'
        : syncStatus.status === 'device'
          ? 'neutral'
          : 'danger';
  const syncLabel: Record<typeof syncStatus.status, string> = {
    idle: 'Not synced yet',
    saving: 'Saving changes…',
    synced: 'All changes saved',
    error: 'Sync issue',
    offline: 'Offline',
    device: 'Saved on this device',
  };

  const formatSample = formatMoney(125000, { currency: pref.currency, locale: pref.locale }, { decimals: 0 });

  return (
    <div className="page settings-page">
      <PageHeader
        eyebrow="Workspace"
        title="Settings"
        description="Make Bloom yours — appearance, preferences, reminders, backups and your account."
      />

      <Tabs<SettingsTab>
        ariaLabel="Settings sections"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'preferences', label: 'Preferences' },
          { value: 'appearance', label: 'Appearance' },
          { value: 'notifications', label: 'Notifications', count: unreadCount > 0 ? unreadCount : undefined },
          { value: 'data', label: 'Backup & data' },
          { value: 'account', label: 'Account' },
        ]}
      />

      {/* ============================== PREFERENCES ============================== */}
      {tab === 'preferences' && (
        <div
          className="tab-panel settings-panel"
          role="tabpanel"
          id="panel-settings-sections-preferences"
          aria-labelledby="tab-settings-sections-preferences"
        >
          <div className="settings-stack">
            <Card className="settings-card">
              <SectionTitle
                title="Your preferences"
                subtitle="These shape how amounts are shown and how Bloom greets you across every page."
              />
              <form onSubmit={onSubmitPreferences} noValidate>
                <FormGrid cols={2}>
                  <Field label="Display name" htmlFor="pref-name" optional hint="Used for greetings on your dashboard and in the sidebar.">
                    <Input
                      id="pref-name"
                      value={pref.name}
                      maxLength={60}
                      placeholder="e.g. Priya Sharma"
                      autoComplete="name"
                      onChange={(event) => setPref((current) => ({ ...current, name: event.target.value }))}
                    />
                  </Field>
                  <Field label="Currency" htmlFor="pref-currency" hint="Changes the currency symbol and formatting. Existing amounts are not converted.">
                    <Select
                      id="pref-currency"
                      value={pref.currency}
                      onChange={(event) => onCurrencyChange(event.target.value)}
                    >
                      {CURRENCIES.map((item) => (
                        <option key={item.code} value={item.code}>{item.label}</option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Number format" htmlFor="pref-locale" hint="Controls digit grouping, like 1,00,000 or 100,000.">
                    <Select
                      id="pref-locale"
                      value={pref.locale}
                      onChange={(event) => setPref((current) => ({ ...current, locale: event.target.value }))}
                    >
                      {LOCALES.map((item) => (
                        <option key={item.code} value={item.code}>{item.code} — {item.label}</option>
                      ))}
                    </Select>
                  </Field>
                  <Field
                    label={`Expected monthly income (${pref.currency})`}
                    htmlFor="pref-income"
                    error={prefErrors.monthlyIncome}
                    optional
                    hint="A planning baseline for your budget. Leave blank if you’d rather not set one."
                  >
                    <Input
                      id="pref-income"
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="0.01"
                      placeholder="e.g. 85000"
                      value={pref.monthlyIncome}
                      onChange={(event) => setPref((current) => ({ ...current, monthlyIncome: event.target.value }))}
                      aria-invalid={prefErrors.monthlyIncome ? true : undefined}
                    />
                  </Field>
                  <Field
                    label="Debt payoff strategy"
                    className="span-2"
                    hint="Used as the default order on the Debt Payoff planner. You can still switch strategies per simulation there."
                  >
                    <SegmentedControl<DebtStrategy>
                      ariaLabel="Debt payoff strategy"
                      value={pref.debtStrategy}
                      onChange={(value) => setPref((current) => ({ ...current, debtStrategy: value }))}
                      options={[
                        { value: 'avalanche', label: 'Avalanche · highest APR first' },
                        { value: 'snowball', label: 'Snowball · smallest balance first' },
                      ]}
                    />
                  </Field>
                </FormGrid>

                <div className="format-preview" aria-live="polite">
                  <span className="format-preview-label">Live formatting preview</span>
                  <strong>{formatSample}</strong>
                  <span>
                    Monthly income {pref.monthlyIncome.trim() !== '' && Number.isFinite(Number(pref.monthlyIncome)) ? formatMoney(Number(pref.monthlyIncome), { currency: pref.currency, locale: pref.locale }, { decimals: 0 }) : 'not set'} · {pref.currency} · {pref.locale}
                  </span>
                </div>

                <div className="form-actions">
                  <span className="form-hint">
                    {prefDirty ? 'You have unsaved preference changes.' : 'All preference changes are saved.'}
                  </span>
                  <div className="form-actions-right">
                    <Button
                      variant="ghost"
                      onClick={() => {
                        setPref(draftFromState(state));
                        setPrefErrors({});
                      }}
                      disabled={!prefDirty}
                    >
                      Reset
                    </Button>
                    <Button variant="primary" type="submit" disabled={!prefDirty}>
                      Save preferences
                    </Button>
                  </div>
                </div>
              </form>
            </Card>

            <Card className="settings-card sample-data-card">
              <SectionTitle
                title="Sample data"
                subtitle="Explore Bloom with a realistic household plan, then clear it in one step whenever you like."
                action={
                  demoCount > 0 ? (
                    <Badge tone="warning" dot>Sample loaded</Badge>
                  ) : (
                    <Badge tone="neutral">Not loaded</Badge>
                  )
                }
              />
              <p className="settings-copy">
                Sample records are tagged as demo data, so removing them never touches transactions, budgets, goals or plans
                you add yourself. If you edit a sample record, it becomes yours and is kept.
              </p>
              <div className="settings-actions">
                {demoCount > 0 ? (
                  <Button variant="secondary" icon={<Trash2 size={16} />} onClick={() => void onRemoveSample()}>
                    Remove {demoCount} sample record{demoCount === 1 ? '' : 's'}
                  </Button>
                ) : (
                  <Button variant="primary" icon={<Sparkles size={16} />} onClick={loadSampleData} disabled={phase !== 'ready'}>
                    Load sample plan
                  </Button>
                )}
                <span className="form-hint">
                  {demoCount > 0
                    ? `${demoCount} sample record${demoCount === 1 ? '' : 's'} currently in this workspace.`
                    : 'Adds transactions, budgets, bills, goals, accounts, SIP plans, a policy and an emergency fund.'}
                </span>
              </div>
            </Card>
          </div>
        </div>
      )}

      {/* ============================== APPEARANCE ============================== */}
      {tab === 'appearance' && (
        <div
          className="tab-panel settings-panel"
          role="tabpanel"
          id="panel-settings-sections-appearance"
          aria-labelledby="tab-settings-sections-appearance"
        >
          <div className="settings-stack">
            <Card className="settings-card">
              <SectionTitle
                title="Choose a theme"
                subtitle="Five carefully tuned palettes. Your choice is saved to your workspace and cached on this device so Bloom opens in the right colours next time."
                action={<Badge tone="primary"><Palette size={13} aria-hidden="true" /> {THEMES.find((theme) => theme.value === state.settings.theme)?.fullName}</Badge>}
              />
              <div className="theme-grid" role="radiogroup" aria-label="Theme">
                {THEMES.map((theme) => {
                  const active = state.settings.theme === theme.value;
                  return (
                    <button
                      key={theme.value}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      className={cx('theme-card', active && 'is-active')}
                      onClick={() => onPickTheme(theme.value)}
                    >
                      <span
                        className="theme-preview"
                        style={{ background: `linear-gradient(135deg, ${theme.colors[0]}, ${theme.colors[3]})` }}
                        aria-hidden="true"
                      >
                        <span className="theme-preview-surface" style={{ background: theme.colors[2] }}>
                          <span style={{ background: theme.colors[1] }} />
                          <span style={{ background: theme.colors[0] }} />
                          <span style={{ background: theme.colors[3] }} />
                        </span>
                      </span>
                      <span className="theme-card-body">
                        <span className="theme-card-title">
                          <span className="theme-card-name">{theme.fullName}</span>
                          {theme.dark && <Badge tone="neutral">Dark</Badge>}
                        </span>
                        <span className="theme-card-desc">{theme.description}</span>
                      </span>
                      <span className={cx('theme-check', active && 'is-on')} aria-hidden="true">
                        {active && <Check size={14} />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </Card>

            <InfoNote tone="info" title="A note on contrast and comfort">
              Every theme is checked for readable text, clear focus rings and distinguishable charts. Your operating
              system’s reduced-motion setting is respected automatically, and you can switch themes anytime from the
              palette icon in the top bar.
            </InfoNote>
          </div>
        </div>
      )}

      {/* ============================= NOTIFICATIONS ============================ */}
      {tab === 'notifications' && (
        <div
          className="tab-panel settings-panel"
          role="tabpanel"
          id="panel-settings-sections-notifications"
          aria-labelledby="tab-settings-sections-notifications"
        >
          <div className="settings-stack">
            <InfoNote tone="info" title="How Bloom reminds you">
              Bloom checks bills, insurance premiums and renewals whenever your workspace refreshes. In-app reminders
              always appear in the bell menu. Browser alerts work while Bloom is open; Web Push can reach you while Bloom
              is closed once the scheduled push function is deployed.
            </InfoNote>

            <Card className="settings-card">
              <SectionTitle
                title="Reminder timing"
                subtitle="Choose how far ahead Bloom starts warning you, and which kinds of reminders it creates."
              />
              <div className="lead-days-control">
                <div className="lead-days-head">
                  <label htmlFor="lead-days-number">Start reminding me this many days before a due date</label>
                  <div className="lead-days-input">
                    <Input
                      id="lead-days-number"
                      type="number"
                      inputMode="numeric"
                      min={LIMITS.leadDays.min}
                      max={LIMITS.leadDays.max}
                      step={1}
                      value={leadDraft}
                      onChange={(event) => onLeadInput(event.target.value)}
                      onBlur={(event) => commitLeadDays(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          commitLeadDays(leadDraft);
                        }
                      }}
                    />
                    <span>days</span>
                  </div>
                </div>
                <input
                  type="range"
                  className="range-input"
                  aria-label="Reminder lead time in days"
                  min={LIMITS.leadDays.min}
                  max={LIMITS.leadDays.max}
                  step={1}
                  value={state.notificationSettings.leadDays}
                  onChange={(event) => {
                    const value = Number(event.target.value);
                    setLeadDraft(String(value));
                    updateNotificationSettings({ leadDays: value });
                  }}
                />
                <div className="lead-days-scale" aria-hidden="true">
                  <span>Same day (0)</span>
                  <span>30 days</span>
                  <span>60 days</span>
                </div>
                <p className="settings-copy">
                  {state.notificationSettings.leadDays === 0
                    ? 'Reminders appear on the due date and stay visible while overdue.'
                    : `Reminders begin ${state.notificationSettings.leadDays} day${state.notificationSettings.leadDays === 1 ? '' : 's'} before a bill or premium is due, and stay visible until it’s paid. Renewal reminders begin up to ${Math.max(state.notificationSettings.leadDays, 30)} days before the renewal date.`}{' '}
                  Each bill can also override this with its own reminder lead time.
                </p>
              </div>

              <div className="switch-list">
                <Switch
                  label="Bill reminders"
                  description="Alerts before a bill is due, on the due date, and when it becomes overdue."
                  checked={state.notificationSettings.billReminders}
                  onChange={(value) => updateNotificationSettings({ billReminders: value })}
                />
                <Switch
                  label="Insurance premium reminders"
                  description="Alerts before each active policy’s next premium is due."
                  checked={state.notificationSettings.premiumReminders}
                  onChange={(value) => updateNotificationSettings({ premiumReminders: value })}
                />
                <Switch
                  label="Insurance renewal reminders"
                  description="Alerts ahead of a policy’s renewal date, and if a renewal has passed."
                  checked={state.notificationSettings.renewalReminders}
                  onChange={(value) => updateNotificationSettings({ renewalReminders: value })}
                />
              </div>
            </Card>

            <Card className="settings-card">
              <SectionTitle
                title="Alert channels"
                subtitle="In-app reminders are always on. Choose whether this device should also show system notifications."
              />

              <div className="channel-list">
                <div className="channel-row">
                  <span className="channel-icon tone-success" aria-hidden="true"><Bell size={18} /></span>
                  <div className="channel-body">
                    <div className="channel-title">
                      <strong>In-app notifications</strong>
                      <Badge tone="success" dot>Always on</Badge>
                    </div>
                    <p>Reminders collect behind the bell in the top bar and on this page, with a full history you can manage.</p>
                  </div>
                </div>

                <div className="channel-row">
                  <span className="channel-icon tone-info" aria-hidden="true"><BellRing size={18} /></span>
                  <div className="channel-body">
                    <div className="channel-title">
                      <strong>Browser alerts</strong>
                      {browserOn ? (
                        <Badge tone="success" dot>On for this device</Badge>
                      ) : browserPermission === 'denied' ? (
                        <Badge tone="danger" dot>Blocked in browser</Badge>
                      ) : browserPermission === 'unsupported' ? (
                        <Badge tone="neutral">Not supported</Badge>
                      ) : (
                        <Badge tone="neutral" dot>Off</Badge>
                      )}
                    </div>
                    <p>
                      {browserPermission === 'unsupported'
                        ? 'This browser doesn’t support system notifications. In-app reminders still work exactly the same.'
                        : browserPermission === 'denied'
                          ? 'Notifications are blocked for this site. Allow notifications for Bloom in your browser’s site settings, then reload this page.'
                          : 'Shows a system notification while Bloom is open in a tab — even if you’re in another app.'}
                    </p>
                    <div className="channel-actions">
                      {browserPermission === 'unsupported' ? (
                        <Button variant="secondary" size="sm" disabled icon={<BellRing size={15} />}>
                          Browser alerts unavailable
                        </Button>
                      ) : browserOn ? (
                        <Button variant="secondary" size="sm" onClick={disableBrowserAlerts}>
                          Turn off browser alerts
                        </Button>
                      ) : (
                        <Button
                          variant={browserPermission === 'denied' ? 'secondary' : 'primary'}
                          size="sm"
                          icon={<BellRing size={15} />}
                          onClick={() => void enableBrowserAlerts()}
                        >
                          {browserPermission === 'denied' ? 'Try again' : browserPermission === 'granted' ? 'Turn on browser alerts' : 'Enable browser alerts'}
                        </Button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="channel-row">
                  <span className="channel-icon tone-accent" aria-hidden="true"><Smartphone size={18} /></span>
                  <div className="channel-body">
                    <div className="channel-title">
                      <strong>Web Push · while Bloom is closed</strong>
                      {pushOn ? (
                        <Badge tone="success" dot>Subscribed on this browser</Badge>
                      ) : !pushSupport.supported ? (
                        <Badge tone="neutral">Unavailable here</Badge>
                      ) : mode !== 'cloud' ? (
                        <Badge tone="warning" dot>Needs cloud sync</Badge>
                      ) : (
                        <Badge tone="neutral" dot>Off</Badge>
                      )}
                    </div>
                    <p>
                      {mode !== 'cloud'
                        ? 'Web Push needs a cloud workspace. Device-only preview can’t receive background reminders. In-app reminders and open-tab browser alerts still work.'
                        : !pushSupport.supported
                          ? pushSupport.reason
                          : pushOn
                            ? 'This browser is subscribed and its Push subscription is saved to your workspace. Once the scheduled send-reminders function is deployed, due reminders arrive even when Bloom is closed.'
                            : 'After you subscribe, the scheduled send-reminders Supabase Edge Function can deliver due reminders to this browser while Bloom is closed. It only works after that function is deployed with VAPID keys.'}
                    </p>
                    {mode === 'cloud' && (
                      <div className="channel-actions">
                        {!pushSupport.supported ? (
                          <Button variant="secondary" size="sm" disabled icon={<Smartphone size={15} />}>
                            Web Push unavailable
                          </Button>
                        ) : pushOn ? (
                          <Button variant="secondary" size="sm" loading={pushBusy} onClick={() => void disablePushAlerts()}>
                            Turn off Web Push
                          </Button>
                        ) : (
                          <Button
                            variant="primary"
                            size="sm"
                            loading={pushBusy}
                            icon={<Smartphone size={15} />}
                            onClick={() => void enablePushAlerts()}
                          >
                            Enable Web Push
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                <div className="channel-row">
                  <span className="channel-icon tone-warning" aria-hidden="true"><Send size={18} /></span>
                  <div className="channel-body">
                    <div className="channel-title">
                      <strong>Test alert</strong>
                    </div>
                    <p>
                      Adds a test notification to your history and, if browser alerts are on, shows a system notification so
                      you can confirm everything works on this device.
                    </p>
                    <div className="channel-actions">
                      <Button variant="secondary" size="sm" icon={<Send size={15} />} loading={testBusy} onClick={() => void onSendTest()}>
                        Send test alert
                      </Button>
                    </div>
                  </div>
                </div>
              </div>
            </Card>

            <Card className="settings-card">
              <SectionTitle
                title="Notification history"
                subtitle={
                  state.notifications.length > 0
                    ? `${state.notifications.length} alert${state.notifications.length === 1 ? '' : 's'} · ${unreadCount} unread`
                    : 'Alerts will collect here as bills, premiums and renewals approach.'
                }
                action={
                  <div className="history-actions">
                    <Button variant="ghost" size="sm" onClick={markAllNotificationsRead} disabled={unreadCount === 0}>
                      Mark all read
                    </Button>
                    <Button variant="ghost" size="sm" icon={<Trash2 size={14} />} onClick={() => void onClearHistory()} disabled={state.notifications.length === 0}>
                      Clear history
                    </Button>
                  </div>
                }
              />
              {state.notifications.length > 0 && (
                <SegmentedControl<HistoryFilter>
                  ariaLabel="Filter notification history"
                  size="sm"
                  value={historyFilter}
                  onChange={setHistoryFilter}
                  options={[
                    { value: 'all', label: `All (${state.notifications.length})` },
                    { value: 'unread', label: `Unread (${unreadCount})` },
                  ]}
                />
              )}
              {historyItems.length === 0 ? (
                <EmptyState
                  compact
                  icon={state.notifications.length === 0 ? <Bell size={22} /> : <Check size={22} />}
                  title={state.notifications.length === 0 ? 'No notifications yet' : 'You’re all caught up'}
                  description={
                    state.notifications.length === 0
                      ? 'When a bill or insurance premium is coming up, Bloom adds a reminder here and shows it behind the bell menu.'
                      : 'Every notification has been read. Switch to “All” to see your history.'
                  }
                />
              ) : (
                <ul className="history-list">
                  {historyItems.map((item) => {
                    const KindIcon = notificationIcon(item.kind);
                    return (
                      <li key={item.id} className={cx('history-item', !item.read && 'is-unread')}>
                        <span className={cx('history-icon', `kind-${item.kind}`)} aria-hidden="true">
                          <KindIcon size={17} />
                        </span>
                        <div className="history-body">
                          <div className="history-title">
                            <strong>{item.title}</strong>
                            {!item.read && (
                              <>
                                <span className="unread-dot" aria-hidden="true" />
                                <span className="sr-only"> (unread)</span>
                              </>
                            )}
                          </div>
                          <p>{item.body}</p>
                          <span className="history-meta">
                            {NOTIFICATION_LABEL[item.kind]} · {formatDateTime(item.createdAt, locale)}
                            {item.isDemo ? ' · Sample' : ''}
                          </span>
                        </div>
                        <div className="history-item-actions">
                          {!item.read && (
                            <IconButton label={`Mark “${item.title}” as read`} size="sm" onClick={() => markNotificationRead(item.id)}>
                              <Check size={15} />
                            </IconButton>
                          )}
                          <IconButton label={`Delete notification: ${item.title}`} size="sm" onClick={() => deleteNotification(item.id)}>
                            <Trash2 size={15} />
                          </IconButton>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          </div>
        </div>
      )}

      {/* ================================ DATA ================================= */}
      {tab === 'data' && (
        <div
          className="tab-panel settings-panel"
          role="tabpanel"
          id="panel-settings-sections-data"
          aria-labelledby="tab-settings-sections-data"
        >
          <div className="settings-stack">
            <div className="dash-grid dash-grid-2">
              <Card className="settings-card backup-card">
                <SectionTitle
                  title="Download a backup"
                  subtitle="One JSON file with every record, plan and preference in this workspace."
                  action={<Badge tone="success"><FileJson size={13} aria-hidden="true" /> {summary.total} record{summary.total === 1 ? '' : 's'}</Badge>}
                />
                <p className="settings-copy">
                  Backups are portable and private: restore them into any Bloom workspace, or keep them as a safety copy
                  before big changes. {mode === 'device' ? 'In device preview, backups are your only copy if you clear browser data.' : 'Cloud data is synced to your Supabase project; a backup adds an extra layer of safety.'}
                </p>
                <div className="backup-counts">
                  {SUMMARY_ROWS.map((row) => (
                    <div key={row.key} className="backup-count">
                      <strong>{summary[row.key]}</strong>
                      <span>{row.label}</span>
                    </div>
                  ))}
                </div>
                <div className="settings-actions">
                  <Button variant="primary" icon={<Download size={16} />} onClick={onDownloadBackup}>
                    Download backup (.json)
                  </Button>
                  <span className="form-hint">File name: {backupFilename(today)}</span>
                </div>
              </Card>

              <Card className="settings-card restore-card">
                <SectionTitle
                  title="Restore from a backup"
                  subtitle="Bring back a Bloom backup, or import an export from the original single-file Bloom demo."
                />
                <p className="settings-copy">
                  Bloom reads the file first and shows you exactly what’s inside before anything changes. Restoring
                  <strong> replaces</strong> the records currently in this workspace, so download a backup of your current
                  data first if you might want it back.
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json,.json"
                  className="visually-hidden-input"
                  onChange={(event) => void onPickBackupFile(event)}
                  aria-label="Choose a Bloom backup file to restore"
                />
                <div className="settings-actions">
                  <Button variant="secondary" icon={<Upload size={16} />} onClick={() => fileInputRef.current?.click()}>
                    Choose backup file…
                  </Button>
                  <span className="form-hint">Accepts .json files up to 15 MB</span>
                </div>
                {restoreError && (
                  <div className="restore-error" role="alert">
                    <TriangleAlert size={16} aria-hidden="true" /> <span>{restoreError}</span>
                  </div>
                )}

                <div className="legacy-block">
                  <h3 className="legacy-block-title">Original Bloom demo data</h3>
                  {legacySummary && legacySummary.total > 0 ? (
                    <p className="settings-copy">
                      Found {legacySummary.total} record{legacySummary.total === 1 ? '' : 's'} saved by the earlier single-file
                      Bloom demo in this browser. Importing copies them in (read-only — the old copy is never changed or
                      deleted) and skips anything already imported.
                    </p>
                  ) : (
                    <p className="settings-copy">No records from the original Bloom demo were found in this browser.</p>
                  )}
                  <div className="settings-actions">
                    <Button
                      variant="secondary"
                      icon={<DatabaseBackup size={16} />}
                      disabled={!legacySummary || legacySummary.total === 0}
                      onClick={onImportLegacy}
                    >
                      Import original Bloom data
                    </Button>
                  </div>
                </div>
              </Card>
            </div>

            <InfoNote tone="info" title="Need a spreadsheet?">
              Every dataset can be exported as CSV from the Reports page’s export centre.{' '}
              <a className="text-btn text-btn-strong" href="#/reports">
                Open Reports &amp; Insights
              </a>
            </InfoNote>

            <Card className="settings-card danger-zone">
              <div className="danger-zone-head">
                <span className="danger-zone-icon" aria-hidden="true"><TriangleAlert size={20} /></span>
                <div>
                  <h2>Danger zone</h2>
                  <p>
                    Erase every record in this workspace and start over. This cannot be undone.
                  </p>
                </div>
              </div>
              <ul className="danger-zone-list">
                <li>
                  <Check size={15} aria-hidden="true" />
                  {mode === 'cloud'
                    ? 'Deletes all Bloom records, plans, preferences and push subscriptions from Supabase for your account. Your login and email stay.'
                    : 'Deletes every preview record, plan and preference saved in this browser. The preview starts empty.'}
                </li>
                <li>
                  <Check size={15} aria-hidden="true" /> Keeps your chosen theme and display name.
                </li>
                <li>
                  <Check size={15} aria-hidden="true" /> Never deletes the original single-file Bloom demo data or any backup file you downloaded.
                </li>
              </ul>
              <div className="settings-actions">
                <Button variant="danger" icon={<Trash2 size={16} />} loading={erasing} onClick={() => void onEraseAll()}>
                  Erase all workspace data
                </Button>
                <span className="form-hint">Download a backup first — erased data can’t be recovered from Bloom.</span>
              </div>
            </Card>
          </div>
        </div>
      )}

      {/* =============================== ACCOUNT =============================== */}
      {tab === 'account' && (
        <div
          className="tab-panel settings-panel"
          role="tabpanel"
          id="panel-settings-sections-account"
          aria-labelledby="tab-settings-sections-account"
        >
          <div className="settings-stack">
            {mode === 'cloud' && user ? (
              <>
                <Card className="settings-card account-card">
                  <div className="account-identity">
                    <span className="avatar avatar-xl" aria-hidden="true">{initials(displayName)}</span>
                    <div className="account-identity-text">
                      <h2>{displayName}</h2>
                      <p>{user.email}</p>
                      <div className="account-badges">
                        <Badge tone="success" dot>Cloud workspace</Badge>
                        {memberSince && <span className="account-since">Member since {memberSince}</span>}
                      </div>
                    </div>
                    <Button variant="secondary" icon={<LogOut size={16} />} loading={signOutBusy} onClick={() => void onSignOut()}>
                      Sign out
                    </Button>
                  </div>
                  <p className="settings-copy">
                    Your records live in your own Supabase project and every row is protected by row-level security, tied
                    to your sign-in. Bloom never shares your data with anyone else.
                  </p>
                </Card>

                <div className="dash-grid dash-grid-2">
                  <Card className="settings-card">
                    <SectionTitle
                      title="Cloud sync"
                      subtitle="Changes save automatically a moment after you make them."
                      action={<Badge tone={syncTone} dot>{syncLabel[syncStatus.status]}</Badge>}
                    />
                    <div className="sync-status-panel">
                      <span className={cx('sync-status-icon', `sync-${syncStatus.status}`)} aria-hidden="true">
                        {syncStatus.status === 'saving' ? (
                          <RefreshCw size={18} className="spin" />
                        ) : syncStatus.status === 'error' || syncStatus.status === 'offline' ? (
                          <CloudOff size={18} />
                        ) : (
                          <Cloud size={18} />
                        )}
                      </span>
                      <div>
                        <strong>{syncLabel[syncStatus.status]}</strong>
                        <p>{syncStatus.message || 'Your workspace is ready.'}</p>
                        {syncStatus.lastSyncedAt && syncStatus.status === 'synced' && (
                          <span className="sync-last">Last saved {formatDateTime(syncStatus.lastSyncedAt, locale)}</span>
                        )}
                      </div>
                    </div>
                    <div className="settings-actions">
                      <Button variant="secondary" icon={<RefreshCw size={16} />} loading={syncing} onClick={() => void onSyncNow()}>
                        Sync now
                      </Button>
                      <span className="form-hint">Signed in as {user.email}</span>
                    </div>
                  </Card>

                  <Card className="settings-card">
                    <SectionTitle title="Password & security" subtitle="Manage how you sign in to Bloom." />
                    <div className="security-row">
                      <span className="channel-icon tone-info" aria-hidden="true"><KeyRound size={18} /></span>
                      <div>
                        <strong>Password</strong>
                        <p>
                          We’ll email a secure, time-limited reset link to <strong>{user.email}</strong>. Open the link in
                          this browser to choose a new password.
                        </p>
                      </div>
                    </div>
                    <div className="settings-actions">
                      <Button variant="secondary" icon={<Mail size={16} />} loading={resetBusy} onClick={() => void onSendPasswordReset()}>
                        Send password reset email
                      </Button>
                    </div>
                  </Card>
                </div>
              </>
            ) : (
              <>
                <Card className="settings-card account-card">
                  <div className="account-identity">
                    <span className="avatar avatar-xl" aria-hidden="true">{initials(displayName)}</span>
                    <div className="account-identity-text">
                      <h2>{displayName}</h2>
                      <p>Device-only preview</p>
                      <div className="account-badges">
                        <Badge tone="warning" dot>Not synced to a cloud</Badge>
                        <Badge tone="neutral"><Smartphone size={13} aria-hidden="true" /> This browser only</Badge>
                      </div>
                    </div>
                    <Button variant="secondary" icon={<LogOut size={16} />} onClick={exitDevicePreview}>
                      Exit device preview
                    </Button>
                  </div>
                  <p className="settings-copy">
                    You’re exploring Bloom in device-only preview. Everything you add is saved in this browser’s local
                    storage and never leaves this device. Clearing your browser data, or using another browser, starts a
                    fresh empty preview.
                  </p>
                </Card>

                <div className="dash-grid dash-grid-2">
                  <Card className="settings-card">
                    <SectionTitle
                      title="Cloud sync"
                      subtitle="Sign in with a Supabase-backed account to sync across devices."
                      action={<Badge tone={syncTone} dot>{syncLabel[syncStatus.status]}</Badge>}
                    />
                    <div className="sync-status-panel">
                      <span className="sync-status-icon sync-device" aria-hidden="true"><Smartphone size={18} /></span>
                      <div>
                        <strong>Saved in this browser only</strong>
                        <p>
                          {config.status === 'configured'
                            ? 'This build is connected to Supabase. Exit the preview to sign in or create an account.'
                            : config.status === 'invalid'
                              ? 'Supabase configuration in this build is invalid, so cloud sync is unavailable.'
                              : 'This build has no Supabase credentials configured, so accounts and cloud sync are switched off.'}
                        </p>
                      </div>
                    </div>
                    {config.status === 'invalid' && (
                      <InfoNote tone="danger" title="Configuration problem">{config.reason}</InfoNote>
                    )}
                    {phase === 'ready' && (
                      <div className="settings-actions">
                        <Button
                          variant="primary"
                          icon={<Cloud size={16} />}
                          onClick={() => {
                            setTab('data');
                          }}
                        >
                          Back up this preview instead
                        </Button>
                      </div>
                    )}
                  </Card>

                  <Card className="settings-card">
                    <SectionTitle title="Make it durable" subtitle="Device preview is ideal for trying Bloom — keep a backup if it becomes your real plan." />
                    <ul className="account-tips">
                      <li><Download size={16} aria-hidden="true" /><span>Download a JSON backup from <strong>Backup &amp; data</strong> whenever you add important records.</span></li>
                      <li><Upload size={16} aria-hidden="true" /><span>Restore that backup later, even inside a signed-in cloud workspace.</span></li>
                      <li><Cloud size={16} aria-hidden="true" /><span>To sync across devices and receive reminders while Bloom is closed, connect Supabase and sign in.</span></li>
                    </ul>
                  </Card>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ============================ RESTORE PREVIEW =========================== */}
      <Modal
        open={pendingRestore !== null}
        onClose={() => setPendingRestore(null)}
        title="Review this backup before restoring"
        description={
          pendingRestore
            ? pendingRestore.source === 'legacy'
              ? 'This file is an export from the original Bloom demo and will be converted safely.'
              : pendingRestore.exportedAt
                ? `Exported ${formatDateTime(pendingRestore.exportedAt, locale)}`
                : 'Bloom backup file'
            : undefined
        }
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setPendingRestore(null)}>
              Cancel
            </Button>
            <Button variant="danger" icon={<History size={16} />} onClick={() => void onConfirmRestore()}>
              Restore this backup…
            </Button>
          </>
        }
      >
        {pendingRestore && pendingSummary && (
          <div className="restore-preview">
            <InfoNote tone="warning" title="Restoring replaces this workspace">
              The backup holds <strong>{pendingSummary.total}</strong> record{pendingSummary.total === 1 ? '' : 's'}. Your
              current <strong>{summary.total}</strong> record{summary.total === 1 ? '' : 's'} will be replaced. Browser alerts and
              Web Push are switched off after restoring so you can re-enable them deliberately.
            </InfoNote>
            <dl className="restore-summary">
              <div>
                <dt>Name in backup</dt>
                <dd>{pendingRestore.state.displayName.trim() || 'Not set'}</dd>
              </div>
              <div>
                <dt>Currency &amp; locale</dt>
                <dd>{pendingRestore.state.settings.currency} · {pendingRestore.state.settings.locale}</dd>
              </div>
              <div>
                <dt>Theme</dt>
                <dd>{THEMES.find((theme) => theme.value === pendingRestore.state.settings.theme)?.fullName ?? pendingRestore.state.settings.theme}</dd>
              </div>
            </dl>
            <ul className="restore-counts">
              {SUMMARY_ROWS.filter((row) => pendingSummary[row.key] > 0).map((row) => (
                <li key={row.key}>
                  <span>{row.label}</span>
                  <strong>{pendingSummary[row.key]}</strong>
                </li>
              ))}
              {pendingSummary.hasEmergencyPlan && (
                <li>
                  <span>Emergency fund plan</span>
                  <strong>Included</strong>
                </li>
              )}
            </ul>
            <p className="restore-note">
              <Info size={14} aria-hidden="true" /> Backup data is sanitised and validated by Bloom before restoring.
            </p>
          </div>
        )}
      </Modal>
    </div>
  );
}
