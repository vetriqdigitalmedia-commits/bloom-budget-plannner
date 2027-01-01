import { useEffect } from 'react';
import { useBloom } from './store/BloomProvider';
import { NAV_ITEMS } from './lib/constants';
import { useHashRoute, type Route } from './lib/routing';
import { Shell } from './components/Shell';
import {
  AuthScreen,
  ConnectScreen,
  LoadErrorScreen,
  RecoveryScreen,
  SplashScreen,
  WorkspaceLoadingScreen,
} from './components/Screens';
import { LegacyPrompt, OnboardingModal } from './components/Prompts';
import { DashboardPage } from './pages/Dashboard';
import { TransactionsPage } from './pages/Transactions';
import { BudgetPage } from './pages/Budget';
import { EnvelopesPage } from './pages/Envelopes';
import { IncomePage } from './pages/Income';
import { AccountsPage } from './pages/Accounts';
import { BillsPage } from './pages/Bills';
import { GoalsPage } from './pages/Goals';
import { EmergencyPage } from './pages/Emergency';
import { DebtPage } from './pages/Debt';
import { CalendarPage } from './pages/CalendarPage';
import { SipPage } from './pages/Sip';
import { InsurancePage } from './pages/Insurance';
import { ReportsPage } from './pages/Reports';
import { SettingsPage } from './pages/Settings';

function renderPage(route: Route) {
  const section = route.section;
  switch (route.page) {
    case 'dashboard':
      return <DashboardPage />;
    case 'transactions':
      return <TransactionsPage section={section} />;
    case 'budget':
      return <BudgetPage section={section} />;
    case 'envelopes':
      return <EnvelopesPage />;
    case 'income':
      return <IncomePage section={section} />;
    case 'accounts':
      return <AccountsPage />;
    case 'bills':
      return <BillsPage section={section} />;
    case 'goals':
      return <GoalsPage section={section} />;
    case 'emergency':
      return <EmergencyPage />;
    case 'debt':
      return <DebtPage />;
    case 'calendar':
      return <CalendarPage />;
    case 'sip':
      return <SipPage />;
    case 'insurance':
      return <InsurancePage section={section} />;
    case 'reports':
      return <ReportsPage />;
    case 'settings':
      return <SettingsPage section={section} />;
  }
}

function ReadyApp() {
  const route = useHashRoute();

  useEffect(() => {
    document.title = `${NAV_ITEMS[route.page].title} · Bloom`;
  }, [route.page]);

  // `?section=new` is a one-shot "open the create form" instruction: pages open
  // their form and immediately clear the section from the hash. Keying by it
  // would remount the page mid-effect and close the form again, so the key
  // deliberately ignores that transient value.
  const pageKey = `${route.page}:${route.section && route.section !== 'new' ? route.section : ''}`;

  return (
    <>
      <Shell route={route}>
        <div key={pageKey} className="page-enter">
          {renderPage(route)}
        </div>
      </Shell>
      <OnboardingModal />
      <LegacyPrompt />
    </>
  );
}

export default function App() {
  const { phase } = useBloom();

  switch (phase) {
    case 'booting':
      return <SplashScreen />;
    case 'config-missing':
      return <ConnectScreen />;
    case 'signed-out':
      return <AuthScreen />;
    case 'recovery':
      return <RecoveryScreen />;
    case 'loading':
      return <WorkspaceLoadingScreen />;
    case 'load-error':
      return <LoadErrorScreen />;
    case 'ready':
      return <ReadyApp />;
  }
}
