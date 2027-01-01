/* eslint-disable react-refresh/only-export-components */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { Session, User } from '@supabase/supabase-js';
import type { ActionResult, BloomState, NotificationItem, ThemeName } from '../types';
import { DEVICE_STATE_KEY, THEME_CACHE_KEY } from '../types';
import { THEMES } from '../lib/constants';
import {
  emptySnapshot,
  eraseWorkspace,
  loadWorkspace,
  syncWorkspace,
  type SyncedSnapshot,
} from '../lib/cloud';
import { buildDemoState, demoRecordCount, removeDemoData } from '../lib/demo';
import { dismissLegacyPrompt, importLegacyData, readLegacyData, type LegacyImportResult } from '../lib/legacy';
import { generateDueNotifications } from '../lib/reminders';
import { todayISO } from '../lib/dates';
import {
  friendlyAuthError,
  friendlyCloudError,
  getSupabase,
  supabaseConfig,
  supabaseConfigured,
  type SupabaseConfigState,
} from '../lib/supabase';
import {
  disableWebPush,
  enableWebPush,
  hasActivePushSubscription,
  notificationPermission,
  requestNotificationPermission,
  showBrowserNotification,
  webPushSupport,
  type PermissionState,
  type PushSupport,
} from '../lib/push';
import { normalizeState, createEmptyState } from '../lib/state';
import { uid } from '../lib/format';
import { ConfirmDialog, type ConfirmOptions } from '../components/ui';
import { CheckCircle2, CircleAlert, Info, X } from 'lucide-react';

export type AppPhase = 'booting' | 'config-missing' | 'signed-out' | 'recovery' | 'loading' | 'ready' | 'load-error';
export type AppMode = 'cloud' | 'device' | null;
export type SyncState = 'idle' | 'saving' | 'synced' | 'error' | 'offline' | 'device';

export interface SyncStatus {
  status: SyncState;
  message: string;
  lastSyncedAt?: string;
}

export interface ToastItem {
  id: number;
  message: string;
  tone: 'success' | 'error' | 'info';
}

export interface AuthResult {
  ok: boolean;
  error?: string;
  needsConfirmation?: boolean;
}

interface BloomContextValue {
  config: SupabaseConfigState;
  phase: AppPhase;
  user: User | null;
  mode: AppMode;
  state: BloomState;
  syncStatus: SyncStatus;
  loadError: string | null;
  authNotice: string | null;
  clearAuthNotice: () => void;
  update: (recipe: (current: BloomState) => BloomState) => void;
  signIn: (email: string, password: string) => Promise<AuthResult>;
  signUp: (email: string, password: string, displayName: string) => Promise<AuthResult>;
  signOut: () => Promise<void>;
  requestPasswordReset: (email: string) => Promise<AuthResult>;
  completePasswordReset: (password: string) => Promise<AuthResult>;
  cancelRecovery: () => Promise<void>;
  retryLoad: () => void;
  retrySync: () => Promise<boolean>;
  flushSync: () => Promise<boolean>;
  enterDevicePreview: () => void;
  exitDevicePreview: () => void;
  startFresh: () => void;
  loadSampleData: () => void;
  removeSampleData: () => void;
  importLegacy: () => LegacyImportResult | null;
  restoreState: (next: BloomState) => void;
  eraseAllData: () => Promise<ActionResult>;
  browserPermission: PermissionState;
  enableBrowserAlerts: () => Promise<boolean>;
  disableBrowserAlerts: () => void;
  pushSupport: PushSupport;
  pushActive: boolean;
  pushBusy: boolean;
  enablePushAlerts: () => Promise<boolean>;
  disablePushAlerts: () => Promise<void>;
  sendTestAlert: () => Promise<{ delivered: boolean }>;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  deleteNotification: (id: string) => void;
  clearNotificationHistory: () => void;
  toast: (message: string, tone?: ToastItem['tone']) => void;
  confirm: (options: ConfirmOptions) => Promise<boolean>;
}

const BloomContext = createContext<BloomContextValue | null>(null);

export function useBloom(): BloomContextValue {
  const value = useContext(BloomContext);
  if (!value) throw new Error('useBloom must be used inside <BloomProvider>');
  return value;
}

/* ------------------------------------------------------------------ */
/* Local helpers                                                       */
/* ------------------------------------------------------------------ */

function applyTheme(theme: ThemeName): void {
  const meta = THEMES.find((item) => item.value === theme) ?? THEMES[0];
  document.documentElement.dataset.theme = meta.value;
  const metaTag = document.querySelector('meta[name="theme-color"]');
  if (metaTag) metaTag.setAttribute('content', meta.themeColor);
  try {
    localStorage.setItem(THEME_CACHE_KEY, meta.value);
  } catch {
    // Theme caching is a nicety; the in-app preference is still saved.
  }
}

function readDeviceState(): BloomState {
  try {
    const raw = localStorage.getItem(DEVICE_STATE_KEY);
    if (!raw) return createEmptyState();
    return normalizeState(JSON.parse(raw));
  } catch {
    return createEmptyState();
  }
}

function writeDeviceState(state: BloomState): boolean {
  try {
    localStorage.setItem(DEVICE_STATE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

function readAuthHashError(): string | null {
  const hash = window.location.hash ?? '';
  if (!hash || hash.startsWith('#/')) return null;
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const error = params.get('error_description') || params.get('error');
  if (!error) return null;
  const code = params.get('error_code') ?? '';
  const text = error.replace(/\+/g, ' ');
  if (code === 'otp_expired' || /expired/i.test(text)) {
    return 'That link has expired or was already used. Request a new one and try again.';
  }
  return text;
}

const INITIAL_PHASE: AppPhase = supabaseConfigured ? 'booting' : 'config-missing';

/* ------------------------------------------------------------------ */
/* Provider                                                            */
/* ------------------------------------------------------------------ */

export function BloomProvider({ children }: { children: ReactNode }) {
  const [phase, setPhaseState] = useState<AppPhase>(INITIAL_PHASE);
  const [user, setUserState] = useState<User | null>(null);
  const [mode, setModeState] = useState<AppMode>(null);
  const [state, setState] = useState<BloomState>(() => createEmptyState());
  const [loadError, setLoadError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(() => (supabaseConfigured ? readAuthHashError() : null));
  const [syncStatus, setSyncStatus] = useState<SyncStatus>({ status: 'idle', message: '' });
  const [browserPermission, setBrowserPermission] = useState<PermissionState>(() => notificationPermission());
  const [, setRecoveryFlag] = useState(false);
  const [pushActive, setPushActive] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [confirmOptions, setConfirmOptions] = useState<ConfirmOptions | null>(null);

  const phaseRef = useRef<AppPhase>(phase);
  const userRef = useRef<User | null>(null);
  const modeRef = useRef<AppMode>(null);
  const stateRef = useRef<BloomState>(state);
  const snapshotRef = useRef<SyncedSnapshot>(emptySnapshot());
  const syncTimerRef = useRef<number | null>(null);
  const syncingRef = useRef(false);
  const pendingSyncRef = useRef(false);
  const syncWaitersRef = useRef<Array<(ok: boolean) => void>>([]);
  const sessionTokenRef = useRef(0);
  const lastSyncedAtRef = useRef<string | undefined>(undefined);
  const loadingUserRef = useRef<string | null>(null);
  const recoveryRef = useRef(false);
  const confirmResolverRef = useRef<((value: boolean) => void) | null>(null);
  const toastIdRef = useRef(0);
  const [clock, setClock] = useState(0);

  const changePhase = useCallback((next: AppPhase) => {
    phaseRef.current = next;
    setPhaseState(next);
  }, []);

  const applyState = useCallback((next: BloomState) => {
    stateRef.current = next;
    setState(next);
  }, []);

  /* ---------------------------- toasts & confirm --------------------------- */

  const toast = useCallback((message: string, tone: ToastItem['tone'] = 'success') => {
    toastIdRef.current += 1;
    const id = toastIdRef.current;
    setToasts((current) => [...current.slice(-3), { id, message, tone }]);
    window.setTimeout(() => {
      setToasts((current) => current.filter((item) => item.id !== id));
    }, tone === 'error' ? 7000 : 4200);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((current) => current.filter((item) => item.id !== id));
  }, []);

  const confirm = useCallback((options: ConfirmOptions) => {
    return new Promise<boolean>((resolve) => {
      if (confirmResolverRef.current) confirmResolverRef.current(false);
      confirmResolverRef.current = resolve;
      setConfirmOptions(options);
    });
  }, []);

  const resolveConfirm = useCallback((value: boolean) => {
    const resolver = confirmResolverRef.current;
    confirmResolverRef.current = null;
    setConfirmOptions(null);
    resolver?.(value);
  }, []);

  /* ------------------------------- cloud sync ------------------------------ */

  const runSync = useCallback(async (): Promise<boolean> => {
    if (modeRef.current !== 'cloud' || phaseRef.current !== 'ready' || !userRef.current) return true;
    if (syncingRef.current) {
      pendingSyncRef.current = true;
      return new Promise<boolean>((resolve) => {
        syncWaitersRef.current.push(resolve);
      });
    }
    const client = getSupabase();
    if (!client) return false;
    const token = sessionTokenRef.current;
    const userId = userRef.current.id;
    syncingRef.current = true;
    let finalOk = true;

    try {
      for (let pass = 0; pass < 6; pass += 1) {
        pendingSyncRef.current = false;
        if (token !== sessionTokenRef.current || modeRef.current !== 'cloud') {
          finalOk = false;
          break;
        }
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          finalOk = false;
          setSyncStatus({
            status: 'offline',
            message: 'You’re offline. Changes are kept in this tab and will sync when you reconnect.',
            lastSyncedAt: lastSyncedAtRef.current,
          });
          break;
        }
        setSyncStatus({ status: 'saving', message: 'Saving changes…', lastSyncedAt: lastSyncedAtRef.current });
        const stateToSync = stateRef.current;
        const outcome = await syncWorkspace(client, userId, stateToSync, snapshotRef.current);
        if (token !== sessionTokenRef.current || modeRef.current !== 'cloud') {
          finalOk = false;
          break;
        }
        snapshotRef.current = outcome.snapshot;
        if (outcome.errors.length > 0) {
          finalOk = false;
          setSyncStatus({
            status: 'error',
            message: friendlyCloudError(outcome.errors[0]),
            lastSyncedAt: lastSyncedAtRef.current,
          });
          break;
        }
        const changedDuring = pendingSyncRef.current || stateRef.current !== stateToSync;
        if (changedDuring) continue;
        const syncedAt = new Date().toISOString();
        lastSyncedAtRef.current = syncedAt;
        setSyncStatus({ status: 'synced', message: 'All changes saved to your Bloom cloud.', lastSyncedAt: syncedAt });
        finalOk = true;
        break;
      }
    } catch (error) {
      finalOk = false;
      if (token === sessionTokenRef.current) {
        setSyncStatus({
          status: 'error',
          message: friendlyCloudError(error),
          lastSyncedAt: lastSyncedAtRef.current,
        });
      }
    } finally {
      syncingRef.current = false;
      const waiters = syncWaitersRef.current;
      syncWaitersRef.current = [];
      for (const resolve of waiters) resolve(finalOk);
    }
    return finalOk;
  }, []);

  const flushSync = useCallback(async (): Promise<boolean> => {
    if (syncTimerRef.current !== null) {
      window.clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    if (modeRef.current !== 'cloud' || phaseRef.current !== 'ready') return true;
    return runSync();
  }, [runSync]);

  const retrySync = useCallback(async () => {
    if (syncTimerRef.current !== null) {
      window.clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    return runSync();
  }, [runSync]);

  /* ---------------------------- workspace loading -------------------------- */

  const beginWorkspace = useCallback(
    async (nextUser: User) => {
      if (loadingUserRef.current === nextUser.id) return;
      const client = getSupabase();
      if (!client) return;
      loadingUserRef.current = nextUser.id;
      sessionTokenRef.current += 1;
      const token = sessionTokenRef.current;
      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current);
        syncTimerRef.current = null;
      }
      pendingSyncRef.current = false;
      recoveryRef.current = false;
      userRef.current = nextUser;
      setUserState(nextUser);
      modeRef.current = 'cloud';
      setModeState('cloud');
      setLoadError(null);
      changePhase('loading');
      try {
        const loaded = await loadWorkspace(client, nextUser.id, nextUser.email);
        if (token !== sessionTokenRef.current) return;
        snapshotRef.current = loaded.snapshot;
        applyState(loaded.state);
        const now = new Date().toISOString();
        lastSyncedAtRef.current = now;
        setSyncStatus({ status: 'synced', message: 'Your workspace is up to date with the cloud.', lastSyncedAt: now });
        changePhase('ready');
      } catch (error) {
        if (token !== sessionTokenRef.current) return;
        const message = friendlyCloudError(error);
        setLoadError(message);
        setSyncStatus({ status: 'error', message });
        changePhase('load-error');
      } finally {
        if (loadingUserRef.current === nextUser.id) loadingUserRef.current = null;
      }
    },
    [applyState, changePhase],
  );

  const resetCloudLocal = useCallback(() => {
    if (syncTimerRef.current !== null) {
      window.clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    sessionTokenRef.current += 1;
    pendingSyncRef.current = false;
    recoveryRef.current = false;
    loadingUserRef.current = null;
    userRef.current = null;
    setUserState(null);
    modeRef.current = null;
    setModeState(null);
    snapshotRef.current = emptySnapshot();
    applyState(createEmptyState());
    setSyncStatus({ status: 'idle', message: '' });
    setPushActive(false);
    setRecoveryFlag(false);
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#/dashboard`);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    changePhase('signed-out');
  }, [applyState, changePhase]);

  /* --------------------------------- boot ---------------------------------- */

  useEffect(() => {
    if (!supabaseConfigured) {
      setPhaseStateAndRef('config-missing');
      return;
    }
    const client = getSupabase();
    if (!client) return;
    let active = true;

    // Note: do not touch an auth-link hash here. Supabase's detectSessionInUrl
    // needs to read the recovery/confirmation tokens before the app changes it.

    const { data: listener } = client.auth.onAuthStateChange((event, session: Session | null) => {
      if (!active) return;
      if (event === 'PASSWORD_RECOVERY') {
        recoveryRef.current = true;
        if (session?.user) {
          userRef.current = session.user;
          setUserState(session.user);
        }
        setRecoveryFlag(true);
        changePhase('recovery');
        return;
      }
      if (event === 'SIGNED_OUT') {
        if (
          phaseRef.current === 'ready' ||
          phaseRef.current === 'loading' ||
          phaseRef.current === 'load-error' ||
          phaseRef.current === 'recovery'
        ) {
          resetCloudLocal();
        }
        return;
      }
      if (event === 'SIGNED_IN' && session?.user) {
        if (recoveryRef.current) return;
        if (phaseRef.current === 'ready' && userRef.current?.id === session.user.id) return;
        if (loadingUserRef.current === session.user.id) return;
        const signedInUser = session.user;
        window.setTimeout(() => {
          if (active && !recoveryRef.current) void beginWorkspace(signedInUser);
        }, 0);
      }
    });

    client.auth
      .getSession()
      .then(({ data }) => {
        if (!active) return;
        if (recoveryRef.current || phaseRef.current === 'recovery') return;
        if (data.session?.user) {
          if (phaseRef.current === 'booting' || phaseRef.current === 'signed-out') void beginWorkspace(data.session.user);
        } else if (phaseRef.current === 'booting') {
          changePhase('signed-out');
        }
      })
      .catch(() => {
        if (!active) return;
        if (phaseRef.current === 'booting') changePhase('signed-out');
      });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [beginWorkspace, changePhase, resetCloudLocal]);

  function setPhaseStateAndRef(next: AppPhase) {
    phaseRef.current = next;
    setPhaseState(next);
  }

  /* --------------------------- auth actions (real) ------------------------- */

  const signIn = useCallback(async (email: string, password: string): Promise<AuthResult> => {
    const client = getSupabase();
    if (!client) return { ok: false, error: 'Cloud sync is not configured for this build.' };
    try {
      const { error } = await client.auth.signInWithPassword({ email: email.trim(), password });
      if (error) return { ok: false, error: friendlyAuthError(error) };
      setAuthNotice(null);
      return { ok: true };
    } catch (error) {
      return { ok: false, error: friendlyAuthError(error) };
    }
  }, []);

  const signUp = useCallback(async (email: string, password: string, displayName: string): Promise<AuthResult> => {
    const client = getSupabase();
    if (!client) return { ok: false, error: 'Cloud sync is not configured for this build.' };
    try {
      const redirectTo = `${window.location.origin}${window.location.pathname}`;
      const { data, error } = await client.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: { display_name: displayName.trim() },
          emailRedirectTo: redirectTo,
        },
      });
      if (error) return { ok: false, error: friendlyAuthError(error) };
      if (!data.session) return { ok: true, needsConfirmation: true };
      return { ok: true };
    } catch (error) {
      return { ok: false, error: friendlyAuthError(error) };
    }
  }, []);

  const requestPasswordReset = useCallback(async (email: string): Promise<AuthResult> => {
    const client = getSupabase();
    if (!client) return { ok: false, error: 'Cloud sync is not configured for this build.' };
    try {
      const { error } = await client.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${window.location.origin}${window.location.pathname}`,
      });
      if (error) return { ok: false, error: friendlyAuthError(error) };
      return { ok: true };
    } catch (error) {
      return { ok: false, error: friendlyAuthError(error) };
    }
  }, []);

  const completePasswordReset = useCallback(
    async (password: string): Promise<AuthResult> => {
      const client = getSupabase();
      if (!client) return { ok: false, error: 'Cloud sync is not configured for this build.' };
      try {
        const { data, error } = await client.auth.updateUser({ password });
        if (error) return { ok: false, error: friendlyAuthError(error) };
        recoveryRef.current = false;
        setRecoveryFlag(false);
        const nextUser = data.user ?? userRef.current;
        if (!nextUser) return { ok: false, error: 'Your session has expired. Please sign in with your new password.' };
        await beginWorkspace(nextUser);
        return { ok: true };
      } catch (error) {
        return { ok: false, error: friendlyAuthError(error) };
      }
    },
    [beginWorkspace],
  );

  const cancelRecovery = useCallback(async () => {
    const client = getSupabase();
    recoveryRef.current = false;
    setRecoveryFlag(false);
    if (client) {
      try {
        await client.auth.signOut({ scope: 'local' });
      } catch {
        // The recovery session is dropped locally either way.
      }
    }
    userRef.current = null;
    setUserState(null);
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#/dashboard`);
    changePhase('signed-out');
  }, [changePhase]);

  const signOut = useCallback(async () => {
    if (modeRef.current === 'device') {
      // Device preview: return to the setup screen; the local preview stays stored.
      const current = stateRef.current;
      writeDeviceState(current);
      modeRef.current = null;
      setModeState(null);
      sessionTokenRef.current += 1;
      setUserState(null);
      userRef.current = null;
      applyState(createEmptyState());
      setSyncStatus({ status: 'idle', message: '' });
      changePhase(supabaseConfigured ? 'signed-out' : 'config-missing');
      return;
    }
    if (modeRef.current !== 'cloud') return;
    const client = getSupabase();
    if (!client) return;
    const saved = await flushSync();
    if (!saved) {
      const proceed = await confirm({
        title: 'Some changes may not be saved',
        message:
          'Bloom couldn’t finish syncing your latest changes to the cloud. Signing out now could lose anything that hasn’t uploaded. You can stay signed in and retry the sync instead.',
        confirmLabel: 'Sign out anyway',
        cancelLabel: 'Stay signed in',
        tone: 'danger',
      });
      if (!proceed) return;
    }
    const currentUser = userRef.current;
    if (currentUser) await disableWebPush(currentUser.id);
    try {
      await client.auth.signOut();
    } catch {
      // Even if the network call fails, clear local session state below.
      await client.auth.signOut({ scope: 'local' }).catch(() => undefined);
    }
    resetCloudLocal();
  }, [applyState, changePhase, confirm, flushSync, resetCloudLocal]);

  const retryLoad = useCallback(() => {
    const currentUser = userRef.current;
    if (currentUser) {
      void beginWorkspace(currentUser);
    } else {
      changePhase('signed-out');
    }
  }, [beginWorkspace, changePhase]);

  /* ------------------------------ device mode ------------------------------ */

  const enterDevicePreview = useCallback(() => {
    sessionTokenRef.current += 1;
    recoveryRef.current = false;
    setRecoveryFlag(false);
    userRef.current = null;
    setUserState(null);
    modeRef.current = 'device';
    setModeState('device');
    const loaded = readDeviceState();
    applyState(loaded);
    setSyncStatus({ status: 'device', message: 'Saved in this browser only.' });
    changePhase('ready');
  }, [applyState, changePhase]);

  const exitDevicePreview = useCallback(() => {
    if (modeRef.current === 'device') writeDeviceState(stateRef.current);
    sessionTokenRef.current += 1;
    modeRef.current = null;
    setModeState(null);
    userRef.current = null;
    setUserState(null);
    applyState(createEmptyState());
    setSyncStatus({ status: 'idle', message: '' });
    changePhase(supabaseConfigured ? 'signed-out' : 'config-missing');
  }, [applyState, changePhase]);

  /* ------------------------------- persistence ----------------------------- */

  const update = useCallback(
    (recipe: (current: BloomState) => BloomState) => {
      const current = stateRef.current;
      const next = recipe(current);
      if (!next || next === current) return;
      applyState(next);
    },
    [applyState],
  );

  useEffect(() => {
    if (phase !== 'ready') return;
    if (mode === 'device') {
      const saved = writeDeviceState(state);
      setSyncStatus(
        saved
          ? { status: 'device', message: 'Saved in this browser only.' }
          : { status: 'error', message: 'This browser blocked local storage. Changes will be lost when you close this tab.' },
      );
      return;
    }
    if (mode === 'cloud') {
      if (syncTimerRef.current !== null) window.clearTimeout(syncTimerRef.current);
      syncTimerRef.current = window.setTimeout(() => {
        syncTimerRef.current = null;
        void runSync();
      }, 700);
    }
    return () => {
      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current);
        syncTimerRef.current = null;
      }
    };
  }, [state, phase, mode, runSync]);

  useEffect(() => {
    if (phase !== 'ready' || mode !== 'cloud') return;
    const onOnline = () => {
      void runSync();
    };
    const onOffline = () => {
      setSyncStatus({
        status: 'offline',
        message: 'You’re offline. Changes are kept in this tab and will sync when you reconnect.',
        lastSyncedAt: lastSyncedAtRef.current,
      });
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [phase, mode, runSync]);

  /* -------------------------------- theme ---------------------------------- */

  useEffect(() => {
    if (phase === 'ready') applyTheme(state.settings.theme);
  }, [phase, state.settings.theme]);

  /* ---------------------------- reminders & push --------------------------- */

  useEffect(() => {
    if (phase !== 'ready') return;
    const timer = window.setInterval(() => setClock((value) => value + 1), 60_000);
    return () => window.clearInterval(timer);
  }, [phase]);

  useEffect(() => {
    if (phase !== 'ready') return;
    const current = stateRef.current;
    const generated = generateDueNotifications(current, todayISO());
    if (generated.added.length === 0) return;
    applyState(generated.state);
    const settings = current.notificationSettings;
    if (settings.browserEnabled && notificationPermission() === 'granted') {
      for (const item of generated.added) {
        void showBrowserNotification({
          title: item.title,
          body: item.body,
          tag: item.dedupeKey,
          url: `/#/${item.page ?? 'dashboard'}`,
        });
      }
    }
    // Deliberately reruns only when the workspace document, phase or minute clock changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, state, clock]);

  useEffect(() => {
    const refresh = () => setBrowserPermission(notificationPermission());
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);

  useEffect(() => {
    if (phase !== 'ready' || mode !== 'cloud') {
      setPushActive(false);
      return;
    }
    let alive = true;
    hasActivePushSubscription().then((active) => {
      if (alive) setPushActive(active);
    });
    return () => {
      alive = false;
    };
  }, [phase, mode, user]);

  /* ------------------------------ data actions ----------------------------- */

  const startFresh = useCallback(() => {
    update((current) => ({
      ...current,
      isDemo: false,
      settings: { ...current.settings, onboardingDone: true },
    }));
  }, [update]);

  const loadSampleData = useCallback(() => {
    const current = stateRef.current;
    if (demoRecordCount(current) > 0) {
      toast('Sample data is already loaded. Remove it first to load a fresh copy.', 'info');
      return;
    }
    applyState(buildDemoState(current));
    toast('Sample plan loaded. Explore every feature, then remove it in Settings.', 'success');
  }, [applyState, toast]);

  const removeSampleData = useCallback(() => {
    const current = stateRef.current;
    const count = demoRecordCount(current);
    if (count === 0) {
      toast('There is no sample data to remove.', 'info');
      return;
    }
    applyState(removeDemoData(current));
    toast(`Removed ${count} sample record${count === 1 ? '' : 's'}. Your own entries are untouched.`, 'success');
  }, [applyState, toast]);

  const importLegacy = useCallback((): LegacyImportResult | null => {
    const legacy = readLegacyData();
    if (!legacy) {
      toast('No original Bloom data was found in this browser.', 'info');
      return null;
    }
    const result = importLegacyData(legacy, stateRef.current, todayISO());
    const scope = modeRef.current === 'device' ? 'device' : userRef.current?.id ?? 'device';
    dismissLegacyPrompt(scope);
    if (result.added.total > 0) {
      applyState(result.state);
      toast(`Imported ${result.added.total} record${result.added.total === 1 ? '' : 's'} from the original Bloom. The old copy is untouched.`, 'success');
    } else {
      toast('All records from the original Bloom are already in this workspace.', 'info');
    }
    return result;
  }, [applyState, toast]);

  const restoreState = useCallback(
    (next: BloomState) => {
      const sanitized = normalizeState({
        ...next,
        notificationSettings: {
          ...next.notificationSettings,
          browserEnabled: false,
          pushEnabled: false,
        },
      });
      applyState(sanitized);
      setBrowserPermission(notificationPermission());
      toast('Backup restored. Re-enable browser alerts below if you want them on this device.', 'success');
    },
    [applyState, toast],
  );

  const eraseAllData = useCallback(async (): Promise<ActionResult> => {
    if (modeRef.current === 'device') {
      const current = stateRef.current;
      const next = createEmptyState();
      next.displayName = current.displayName;
      next.settings.theme = current.settings.theme;
      next.settings.onboardingDone = true;
      applyState(next);
      writeDeviceState(next);
      toast('All preview data erased from this browser.', 'success');
      return { ok: true };
    }
    const client = getSupabase();
    const currentUser = userRef.current;
    if (modeRef.current !== 'cloud' || !client || !currentUser) {
      return { ok: false, error: 'Erase is only available inside a workspace.' };
    }
    const synced = await flushSync();
    if (!synced) {
      return {
        ok: false,
        error: 'Bloom couldn’t reach the cloud to erase your data. Check your connection and try again.',
      };
    }
    await disableWebPush(currentUser.id);
    const errors = await eraseWorkspace(client, currentUser.id);
    if (errors.length > 0) {
      // Reload the true cloud state so local data and the sync baseline never drift.
      void beginWorkspace(currentUser);
      return { ok: false, error: friendlyCloudError(errors[0]) };
    }
    const current = stateRef.current;
    const next = createEmptyState();
    next.displayName = current.displayName;
    next.settings.theme = current.settings.theme;
    next.settings.onboardingDone = true;
    snapshotRef.current = emptySnapshot();
    pendingSyncRef.current = false;
    setPushActive(false);
    applyState(next);
    toast('All workspace data erased. Your sign-in is unchanged.', 'success');
    return { ok: true };
  }, [applyState, beginWorkspace, flushSync, toast]);

  /* --------------------------- notification actions ------------------------ */

  const enableBrowserAlerts = useCallback(async (): Promise<boolean> => {
    let permission = notificationPermission();
    if (permission === 'unsupported') {
      toast('This browser does not support system notifications. In-app reminders still work.', 'error');
      return false;
    }
    if (permission === 'denied') {
      toast(
        'Notifications are blocked for this site. Open your browser’s site settings, allow notifications for Bloom, then try again.',
        'error',
      );
      setBrowserPermission('denied');
      return false;
    }
    if (permission === 'default') {
      permission = await requestNotificationPermission();
    }
    setBrowserPermission(permission);
    if (permission !== 'granted') {
      toast('Permission was not granted, so browser alerts are still off. You can allow them in your browser’s site settings.', 'info');
      return false;
    }
    update((current) => ({
      ...current,
      notificationSettings: { ...current.notificationSettings, browserEnabled: true },
    }));
    toast('Browser alerts are on for this device. Reminders will appear while Bloom is open.', 'success');
    return true;
  }, [toast, update]);

  const disableBrowserAlerts = useCallback(() => {
    update((current) => ({
      ...current,
      notificationSettings: { ...current.notificationSettings, browserEnabled: false },
    }));
    toast('Browser alerts turned off for this device. In-app reminders still appear here.', 'info');
  }, [toast, update]);

  const enablePushAlerts = useCallback(async (): Promise<boolean> => {
    const currentUser = userRef.current;
    if (modeRef.current !== 'cloud' || !currentUser) {
      toast('Web Push needs cloud sync. Connect Supabase and sign in to enable it.', 'error');
      return false;
    }
    setPushBusy(true);
    try {
      const result = await enableWebPush(currentUser.id);
      if (!result.ok) {
        toast(result.error ?? 'Could not enable Web Push.', 'error');
        setBrowserPermission(notificationPermission());
        return false;
      }
      setBrowserPermission('granted');
      setPushActive(true);
      update((current) => ({
        ...current,
        notificationSettings: { ...current.notificationSettings, browserEnabled: true, pushEnabled: true },
      }));
      toast('Web Push enabled for this browser. Reminders can now arrive while Bloom is closed.', 'success');
      return true;
    } finally {
      setPushBusy(false);
    }
  }, [toast, update]);

  const disablePushAlerts = useCallback(async () => {
    setPushBusy(true);
    try {
      await disableWebPush(userRef.current?.id);
      setPushActive(false);
      update((current) => ({
        ...current,
        notificationSettings: { ...current.notificationSettings, pushEnabled: false },
      }));
      toast('Web Push turned off for this browser.', 'info');
    } finally {
      setPushBusy(false);
    }
  }, [toast, update]);

  const sendTestAlert = useCallback(async (): Promise<{ delivered: boolean }> => {
    const item: NotificationItem = {
      id: uid('ntf'),
      kind: 'test',
      title: 'Test alert from Bloom',
      body: 'Browser alerts are working on this device. Bloom will let you know before bills and premiums are due.',
      createdAt: new Date().toISOString(),
      read: false,
      page: 'settings',
      dedupeKey: `test:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`,
    };
    applyState({
      ...stateRef.current,
      notifications: [item, ...stateRef.current.notifications].slice(0, 300),
    });
    const permission = notificationPermission();
    const enabled = stateRef.current.notificationSettings.browserEnabled;
    if (enabled && permission === 'granted') {
      const shown = await showBrowserNotification({
        title: item.title,
        body: item.body,
        tag: item.dedupeKey,
        url: '/#/settings?section=notifications',
      });
      if (shown) {
        toast('Test alert sent. Check your system notifications and the bell menu.', 'success');
        return { delivered: true };
      }
    }
    toast('Test alert added to your in-app notification history. Turn on browser alerts to also see system notifications.', 'info');
    return { delivered: false };
  }, [applyState, toast]);

  const markNotificationRead = useCallback(
    (id: string) => {
      update((current) => {
        let changed = false;
        const notifications = current.notifications.map((item) => {
          if (item.id !== id || item.read) return item;
          changed = true;
          return { ...item, read: true };
        });
        return changed ? { ...current, notifications } : current;
      });
    },
    [update],
  );

  const markAllNotificationsRead = useCallback(() => {
    update((current) => {
      if (!current.notifications.some((item) => !item.read)) return current;
      return { ...current, notifications: current.notifications.map((item) => ({ ...item, read: true })) };
    });
  }, [update]);

  const deleteNotification = useCallback(
    (id: string) => {
      update((current) => ({ ...current, notifications: current.notifications.filter((item) => item.id !== id) }));
    },
    [update],
  );

  const clearNotificationHistory = useCallback(() => {
    update((current) => (current.notifications.length === 0 ? current : { ...current, notifications: [] }));
    toast('Notification history cleared. Already-delivered reminders won’t reappear.', 'info');
  }, [toast, update]);

  const clearAuthNotice = useCallback(() => setAuthNotice(null), []);

  /* --------------------------------- render -------------------------------- */

  const pushSupport = webPushSupport();

  const value: BloomContextValue = {
    config: supabaseConfig,
    phase,
    user,
    mode,
    state,
    syncStatus,
    loadError,
    authNotice,
    clearAuthNotice,
    update,
    signIn,
    signUp,
    signOut,
    requestPasswordReset,
    completePasswordReset,
    cancelRecovery,
    retryLoad,
    retrySync,
    flushSync,
    enterDevicePreview,
    exitDevicePreview,
    startFresh,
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
    toast,
    confirm,
  };

  return (
    <BloomContext.Provider value={value}>
      {children}
      <ConfirmDialog options={confirmOptions} onResolve={resolveConfirm} />
      <div className="toast-region" aria-live="polite" aria-atomic="false">
        {toasts.map((item) => (
          <div key={item.id} className={`toast toast-${item.tone}`} role={item.tone === 'error' ? 'alert' : 'status'}>
            <span className="toast-icon" aria-hidden="true">
              {item.tone === 'success' ? <CheckCircle2 size={18} /> : item.tone === 'error' ? <CircleAlert size={18} /> : <Info size={18} />}
            </span>
            <span className="toast-message">{item.message}</span>
            <button type="button" className="toast-close" aria-label="Dismiss notification" onClick={() => dismissToast(item.id)}>
              <X size={15} />
            </button>
          </div>
        ))}
      </div>
    </BloomContext.Provider>
  );
}
