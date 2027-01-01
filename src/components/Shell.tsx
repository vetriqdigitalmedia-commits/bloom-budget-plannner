import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  LayoutDashboard,
  ArrowLeftRight,
  PieChart,
  Wallet,
  HandCoins,
  Landmark,
  ReceiptText,
  Target,
  ShieldCheck,
  TrendingDown,
  CalendarDays,
  ChartLine,
  HeartPulse,
  FileBarChart,
  Settings,
  Bell,
  Menu,
  X,
  Palette,
  LogOut,
  Cloud,
  CloudOff,
  RefreshCw,
  Smartphone,
  Check,
  ChevronRight,
  Sparkles,
  Trash2,
  CircleAlert,
  Info,
  MoreHorizontal,
  UserRound,
  SlidersHorizontal,
  DatabaseBackup,
  Shield,
  type LucideIcon,
} from 'lucide-react';
import type { NotificationItem, PageId } from '../types';
import { MOBILE_TABS, NAV_GROUPS, NAV_ITEMS, THEMES } from '../lib/constants';
import { formatDateTime } from '../lib/dates';
import { initials } from '../lib/format';
import { navigate, type Route } from '../lib/routing';
import { useBloom } from '../store/BloomProvider';
import { BloomLogo, BloomMark, VetriqBadge, VetriqCredit } from './Logo';
import { Badge, IconButton, cx } from './ui';

const PAGE_ICONS: Record<PageId, LucideIcon> = {
  dashboard: LayoutDashboard,
  transactions: ArrowLeftRight,
  budget: PieChart,
  envelopes: Wallet,
  income: HandCoins,
  accounts: Landmark,
  bills: ReceiptText,
  goals: Target,
  emergency: ShieldCheck,
  debt: TrendingDown,
  calendar: CalendarDays,
  sip: ChartLine,
  insurance: HeartPulse,
  reports: FileBarChart,
  settings: Settings,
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
      return Shield;
    case 'test':
      return Bell;
    default:
      return Info;
  }
}

export function Shell({ route, children }: { route: Route; children: ReactNode }) {
  const {
    state,
    user,
    mode,
    phase,
    syncStatus,
    retrySync,
    toast,
    update,
    confirm,
    signOut,
    removeSampleData,
    markNotificationRead,
    markAllNotificationsRead,
    deleteNotification,
    clearNotificationHistory,
  } = useBloom();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [openPopover, setOpenPopover] = useState<'theme' | 'notifications' | 'profile' | null>(null);
  const themeRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);
  const drawerRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);

  const unread = state.notifications.filter((item) => !item.read).length;
  const displayName =
    state.displayName.trim() ||
    (user?.email ? user.email.split('@')[0] : mode === 'device' ? 'Preview guest' : 'Friend');
  const emailLine = user?.email ?? (mode === 'device' ? 'Device-only preview' : '');
  const hasDemo = state.isDemo || state.transactions.some((t) => t.isDemo);

  useEffect(() => {
    setOpenPopover(null);
    setDrawerOpen(false);
  }, [route.page, route.section]);

  useEffect(() => {
    if (!openPopover) return;
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (openPopover === 'theme' && themeRef.current?.contains(target)) return;
      if (openPopover === 'notifications' && notifRef.current?.contains(target)) return;
      if (openPopover === 'profile' && profileRef.current?.contains(target)) return;
      setOpenPopover(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenPopover(null);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [openPopover]);

  useEffect(() => {
    if (!drawerOpen) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const panel = drawerRef.current;
    const closeBtn = panel?.querySelector<HTMLElement>('[data-drawer-close]');
    closeBtn?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setDrawerOpen(false);
        return;
      }
      if (event.key !== 'Tab' || !panel) return;
      const focusables = Array.from(
        panel.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.offsetParent !== null);
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && (document.activeElement === first || !panel.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.body.style.overflow = previousOverflow;
      if (previous && document.contains(previous)) previous.focus({ preventScroll: true });
    };
  }, [drawerOpen]);

  const go = (page: PageId, section?: string) => {
    setDrawerOpen(false);
    setOpenPopover(null);
    navigate(page, section);
  };

  const onSyncClick = async () => {
    if (mode === 'cloud' && (syncStatus.status === 'error' || syncStatus.status === 'offline')) {
      const ok = await retrySync();
      toast(ok ? 'Sync complete. Everything is saved.' : 'Still unable to sync. Check your connection and try again.', ok ? 'success' : 'error');
    } else if (mode === 'device') {
      go('settings', 'account');
    } else {
      go('settings', 'data');
    }
  };

  const syncMeta: Record<typeof syncStatus.status, { label: string; icon: LucideIcon; spin?: boolean }> = {
    idle: { label: 'Not synced', icon: Cloud },
    saving: { label: 'Saving…', icon: RefreshCw, spin: true },
    synced: { label: 'Synced', icon: Cloud },
    error: { label: 'Sync issue', icon: CircleAlert },
    offline: { label: 'Offline', icon: CloudOff },
    device: { label: 'On this device', icon: Smartphone },
  };
  const syncInfo = syncMeta[syncStatus.status];
  const SyncIcon = syncInfo.icon;

  const onNotificationClick = (item: NotificationItem) => {
    markNotificationRead(item.id);
    setOpenPopover(null);
    if (item.page) navigate(item.page, item.page === 'settings' ? 'notifications' : undefined);
  };

  const onClearHistory = async () => {
    const ok = await confirm({
      title: 'Clear notification history?',
      message: 'This removes the alerts listed here. Reminders that were already delivered stay remembered and will not appear again.',
      confirmLabel: 'Clear history',
      tone: 'danger',
    });
    if (ok) clearNotificationHistory();
  };

  const onRemoveDemo = async () => {
    const ok = await confirm({
      title: 'Remove sample data?',
      message: 'Every sample record is removed. Anything you added or edited yourself stays, along with your theme and preferences.',
      confirmLabel: 'Remove sample data',
      tone: 'danger',
    });
    if (ok) removeSampleData();
  };

  const renderNav = (onPick?: () => void) => (
    <nav className="nav" aria-label="Main navigation">
      {NAV_GROUPS.map((group) => (
        <div className="nav-group" key={group.label}>
          <div className="nav-group-label">{group.label}</div>
          {group.items.map((item) => {
            const Icon = PAGE_ICONS[item.id];
            const active = route.page === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={cx('nav-item', active && 'is-active')}
                aria-current={active ? 'page' : undefined}
                onClick={() => {
                  onPick?.();
                  setDrawerOpen(false);
                  setOpenPopover(null);
                  navigate(item.id);
                }}
              >
                <Icon size={18} aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      ))}
      <div className="nav-group nav-group-last">
        <button
          type="button"
          className={cx('nav-item', route.page === 'settings' && 'is-active')}
          aria-current={route.page === 'settings' ? 'page' : undefined}
          onClick={() => {
            onPick?.();
            setDrawerOpen(false);
            setOpenPopover(null);
            navigate('settings');
          }}
        >
          <Settings size={18} aria-hidden="true" />
          <span>Settings</span>
        </button>
      </div>
    </nav>
  );

  return (
    <div className="app-shell">
      <button
        type="button"
        className="skip-link"
        onClick={() => {
          mainRef.current?.focus();
          mainRef.current?.scrollIntoView({ block: 'start' });
        }}
      >
        Skip to main content
      </button>

      <aside className="sidebar">
        <div className="sidebar-head">
          <button type="button" className="brand-btn" onClick={() => go('dashboard')} aria-label="Bloom — go to dashboard">
            <BloomLogo />
          </button>
        </div>
        <div className="sidebar-scroll">{renderNav()}</div>
        <div className="sidebar-foot">
          <div className="sidebar-mode">
            {mode === 'device' ? <Smartphone size={15} aria-hidden="true" /> : <Cloud size={15} aria-hidden="true" />}
            <span>{mode === 'device' ? 'Device preview · not synced' : 'Private cloud workspace'}</span>
          </div>
          <VetriqBadge />
        </div>
      </aside>

      {drawerOpen && (
        <div className="drawer-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setDrawerOpen(false); }}>
          <div className="mobile-drawer" ref={drawerRef} role="dialog" aria-modal="true" aria-label="Navigation menu">
            <div className="drawer-head">
              <BloomLogo compact />
              <IconButton label="Close navigation" variant="secondary" data-drawer-close onClick={() => setDrawerOpen(false)}>
                <X size={18} />
              </IconButton>
            </div>
            <div className="drawer-scroll">{renderNav()}</div>
            <div className="drawer-foot">
              <div className="drawer-user">
                <span className="avatar avatar-sm" aria-hidden="true">{initials(displayName)}</span>
                <div>
                  <strong>{displayName}</strong>
                  <span>{emailLine || (mode === 'device' ? 'Saved in this browser' : '')}</span>
                </div>
              </div>
              <VetriqBadge compact />
            </div>
          </div>
        </div>
      )}

      <div className="app-body">
        <header className="topbar">
          <div className="topbar-left">
            <IconButton
              label="Open navigation"
              variant="ghost"
              className="topbar-menu-btn"
              aria-expanded={drawerOpen}
              onClick={() => setDrawerOpen(true)}
            >
              <Menu size={20} />
            </IconButton>
            <button type="button" className="topbar-brand" onClick={() => go('dashboard')} aria-label="Bloom — dashboard">
              <BloomMark size={28} />
              <span>Bloom</span>
            </button>
            <div className="topbar-crumb">
              <span>Workspace</span>
              <ChevronRight size={14} aria-hidden="true" />
              <strong>{NAV_ITEMS[route.page].label}</strong>
            </div>
          </div>

          <div className="topbar-right">
            <button
              type="button"
              className={cx('sync-chip', `sync-${syncStatus.status}`)}
              onClick={onSyncClick}
              aria-label={`Sync status: ${syncInfo.label}. ${syncStatus.message}`}
              title={
                syncStatus.lastSyncedAt && syncStatus.status === 'synced'
                  ? `${syncStatus.message} Last saved ${formatDateTime(syncStatus.lastSyncedAt, state.settings.locale)}.`
                  : syncStatus.message
              }
            >
              <SyncIcon size={15} className={cx(syncInfo.spin && 'spin')} aria-hidden="true" />
              <span className="sync-chip-label">{syncInfo.label}</span>
            </button>

            <div className="popover-wrap" ref={themeRef}>
              <IconButton
                label={`Theme: ${THEMES.find((t) => t.value === state.settings.theme)?.fullName ?? 'Emerald'}. Change theme`}
                variant="ghost"
                aria-haspopup="menu"
                aria-expanded={openPopover === 'theme'}
                onClick={() => setOpenPopover((current) => (current === 'theme' ? null : 'theme'))}
              >
                <Palette size={19} />
              </IconButton>
              {openPopover === 'theme' && (
                <div className="popover theme-popover" role="menu" aria-label="Choose a theme">
                  <div className="popover-heading">Appearance</div>
                  <div className="theme-quick-list">
                    {THEMES.map((theme) => (
                      <button
                        key={theme.value}
                        type="button"
                        role="menuitemradio"
                        aria-checked={state.settings.theme === theme.value}
                        className={cx('theme-quick-item', state.settings.theme === theme.value && 'is-active')}
                        onClick={() => {
                          update((current) => ({
                            ...current,
                            settings: { ...current.settings, theme: theme.value },
                          }));
                          setOpenPopover(null);
                        }}
                      >
                        <span
                          className="theme-swatch"
                          style={{ background: `linear-gradient(135deg, ${theme.colors[0]}, ${theme.colors[3]})` }}
                          aria-hidden="true"
                        />
                        <span className="theme-quick-name">{theme.fullName}</span>
                        {state.settings.theme === theme.value && <Check size={16} aria-hidden="true" />}
                      </button>
                    ))}
                  </div>
                  <button type="button" className="popover-link" onClick={() => go('settings', 'appearance')}>
                    Theme settings
                  </button>
                </div>
              )}
            </div>

            <div className="popover-wrap" ref={notifRef}>
              <button
                type="button"
                className="icon-btn icon-btn-ghost icon-btn-md bell-btn"
                aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
                aria-haspopup="dialog"
                aria-expanded={openPopover === 'notifications'}
                onClick={() => setOpenPopover((current) => (current === 'notifications' ? null : 'notifications'))}
              >
                <Bell size={19} />
                {unread > 0 && <span className="bell-badge" aria-hidden="true">{unread > 9 ? '9+' : unread}</span>}
              </button>
              {openPopover === 'notifications' && (
                <div className="popover notif-panel" role="dialog" aria-label="Notifications">
                  <div className="notif-head">
                    <div>
                      <strong>Notifications</strong>
                      <span>{unread > 0 ? `${unread} unread` : 'You’re all caught up'}</span>
                    </div>
                    <div className="notif-head-actions">
                      <button
                        type="button"
                        className="text-btn"
                        onClick={markAllNotificationsRead}
                        disabled={unread === 0}
                      >
                        Mark all read
                      </button>
                      <button
                        type="button"
                        className="text-btn"
                        onClick={onClearHistory}
                        disabled={state.notifications.length === 0}
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                  <div className="notif-list">
                    {state.notifications.length === 0 ? (
                      <div className="notif-empty">
                        <span className="notif-empty-icon" aria-hidden="true"><Bell size={20} /></span>
                        <strong>No notifications yet</strong>
                        <p>Bill, premium and renewal reminders will collect here when they’re due.</p>
                      </div>
                    ) : (
                      state.notifications.map((item) => {
                        const KindIcon = notificationIcon(item.kind);
                        return (
                          <div key={item.id} className={cx('notif-item', !item.read && 'is-unread')}>
                            <button type="button" className="notif-main" onClick={() => onNotificationClick(item)}>
                              <span className={cx('notif-kind', `kind-${item.kind}`)} aria-hidden="true">
                                <KindIcon size={16} />
                              </span>
                              <span className="notif-text">
                                <span className="notif-title">
                                  {item.title}
                                  {!item.read && (
                                    <>
                                      <span className="unread-dot" aria-hidden="true" />
                                      <span className="sr-only"> (unread)</span>
                                    </>
                                  )}
                                </span>
                                <span className="notif-body">{item.body}</span>
                                <span className="notif-time">{formatDateTime(item.createdAt, state.settings.locale)}</span>
                              </span>
                            </button>
                            <IconButton
                              label={`Delete notification: ${item.title}`}
                              size="sm"
                              onClick={() => deleteNotification(item.id)}
                              className="notif-delete"
                            >
                              <X size={14} />
                            </IconButton>
                          </div>
                        );
                      })
                    )}
                  </div>
                  <div className="notif-foot">
                    <button type="button" className="popover-link" onClick={() => go('settings', 'notifications')}>
                      <SlidersHorizontal size={14} aria-hidden="true" /> Notification settings
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="popover-wrap" ref={profileRef}>
              <button
                type="button"
                className="avatar-btn"
                aria-label={`Account menu for ${displayName}`}
                aria-haspopup="menu"
                aria-expanded={openPopover === 'profile'}
                onClick={() => setOpenPopover((current) => (current === 'profile' ? null : 'profile'))}
              >
                <span className="avatar" aria-hidden="true">{initials(displayName)}</span>
              </button>
              {openPopover === 'profile' && (
                <div className="popover profile-popover" role="menu" aria-label="Account menu">
                  <div className="profile-summary">
                    <span className="avatar avatar-lg" aria-hidden="true">{initials(displayName)}</span>
                    <div>
                      <strong>{displayName}</strong>
                      {emailLine && <span>{emailLine}</span>}
                    </div>
                  </div>
                  <div className="profile-mode">
                    {mode === 'device' ? (
                      <Badge tone="warning" dot>Device-only preview</Badge>
                    ) : (
                      <Badge tone="success" dot>Cloud workspace</Badge>
                    )}
                  </div>
                  <div className="popover-divider" />
                  <button type="button" role="menuitem" className="popover-item" onClick={() => go('settings', 'preferences')}>
                    <UserRound size={16} aria-hidden="true" /> Profile & preferences
                  </button>
                  <button type="button" role="menuitem" className="popover-item" onClick={() => go('settings', 'notifications')}>
                    <Bell size={16} aria-hidden="true" /> Notifications
                  </button>
                  <button type="button" role="menuitem" className="popover-item" onClick={() => go('settings', 'data')}>
                    <DatabaseBackup size={16} aria-hidden="true" /> Backup & data
                  </button>
                  <div className="popover-divider" />
                  <button
                    type="button"
                    role="menuitem"
                    className="popover-item popover-item-danger"
                    onClick={() => {
                      setOpenPopover(null);
                      void signOut();
                    }}
                  >
                    <LogOut size={16} aria-hidden="true" /> {mode === 'device' ? 'Exit device preview' : 'Sign out'}
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main id="main-content" ref={mainRef} className="main-content" tabIndex={-1}>
          {hasDemo && (
            <div className="demo-banner" role="status">
              <div className="demo-banner-text">
                <Sparkles size={16} aria-hidden="true" />
                <span><strong>Sample plan loaded.</strong> Explore every feature — remove it anytime and keep anything you add.</span>
              </div>
              <button type="button" className="demo-banner-btn" onClick={onRemoveDemo}>
                <Trash2 size={14} aria-hidden="true" /> Remove sample data
              </button>
            </div>
          )}
          {children}
        </main>

        <footer className="app-footer">
          <span className="app-footer-brand">
            <BloomMark size={18} />
            <span>Bloom · Smart Budget Planner</span>
          </span>
          <VetriqCredit className="app-footer-credit" />
        </footer>

        <nav className="bottom-nav" aria-label="Primary mobile navigation">
          {MOBILE_TABS.map((page) => {
            const Icon = PAGE_ICONS[page];
            const active = route.page === page;
            return (
              <button
                key={page}
                type="button"
                className={cx('bottom-nav-item', active && 'is-active')}
                aria-current={active ? 'page' : undefined}
                onClick={() => go(page)}
              >
                <Icon size={20} aria-hidden="true" />
                <span>{NAV_ITEMS[page].shortLabel}</span>
              </button>
            );
          })}
          <button
            type="button"
            className={cx('bottom-nav-item', (!MOBILE_TABS.includes(route.page) || drawerOpen) && 'is-active')}
            onClick={() => setDrawerOpen(true)}
            aria-label="More pages"
          >
            <MoreHorizontal size={20} aria-hidden="true" />
            <span>More</span>
          </button>
        </nav>
      </div>
    </div>
  );
}
