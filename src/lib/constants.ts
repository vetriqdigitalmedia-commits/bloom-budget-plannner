import type {
  BillCategory,
  BillFrequency,
  GoalPriority,
  InsuranceFrequency,
  PageId,
  PolicyStatus,
  PolicyType,
  ThemeName,
  TransactionType,
} from '../types';

/* ------------------------------------------------------------------ */
/* Themes                                                              */
/* ------------------------------------------------------------------ */

export interface ThemeMeta {
  value: ThemeName;
  label: string;
  fullName: string;
  description: string;
  /** Swatch preview: [primary, soft, surface, accent] */
  colors: [string, string, string, string];
  themeColor: string;
  dark?: boolean;
}

export const THEMES: ThemeMeta[] = [
  {
    value: 'emerald',
    label: 'Emerald',
    fullName: 'Emerald Green',
    description: 'Fresh, grounded and focused.',
    colors: ['#0B7F58', '#D9F2E6', '#F3F8F4', '#F4B740'],
    themeColor: '#F3F8F4',
  },
  {
    value: 'ocean',
    label: 'Ocean',
    fullName: 'Ocean Blue',
    description: 'Clear, calm and dependable.',
    colors: ['#1663C7', '#DCEBFF', '#F1F6FC', '#0EA5B7'],
    themeColor: '#F1F6FC',
  },
  {
    value: 'lavender',
    label: 'Lavender',
    fullName: 'Lavender',
    description: 'Soft, creative and thoughtful.',
    colors: ['#6D4AD8', '#E9E1FC', '#F6F3FC', '#C084FC'],
    themeColor: '#F6F3FC',
  },
  {
    value: 'rose',
    label: 'Rose',
    fullName: 'Rose',
    description: 'Warm, optimistic and bold.',
    colors: ['#C23D6C', '#FBE0EA', '#FCF3F6', '#F59E0B'],
    themeColor: '#FCF3F6',
  },
  {
    value: 'dark',
    label: 'Dark',
    fullName: 'Dark Mode',
    description: 'Midnight navy with a mint glow.',
    colors: ['#34D399', '#60A5FA', '#111A2E', '#0B1120'],
    themeColor: '#0B1120',
    dark: true,
  },
];

export const DEFAULT_THEME: ThemeName = 'emerald';

/* ------------------------------------------------------------------ */
/* Navigation                                                          */
/* ------------------------------------------------------------------ */

export interface NavItem {
  id: PageId;
  label: string;
  shortLabel: string;
  title: string;
  description: string;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

export const NAV_ITEMS: Record<PageId, NavItem> = {
  dashboard: {
    id: 'dashboard',
    label: 'Dashboard',
    shortLabel: 'Home',
    title: 'Dashboard',
    description: 'Your complete money picture at a glance.',
  },
  transactions: {
    id: 'transactions',
    label: 'Transactions',
    shortLabel: 'Transactions',
    title: 'Transactions',
    description: 'Every income and expense, organised in one place.',
  },
  budget: {
    id: 'budget',
    label: 'Monthly Budget',
    shortLabel: 'Budget',
    title: 'Monthly Budget',
    description: 'Give every category a limit and see what is left.',
  },
  envelopes: {
    id: 'envelopes',
    label: 'Cash Envelopes',
    shortLabel: 'Envelopes',
    title: 'Cash Envelopes',
    description: 'Set money aside for the things you spend on every month.',
  },
  income: {
    id: 'income',
    label: 'Income & Paychecks',
    shortLabel: 'Income',
    title: 'Income & Paychecks',
    description: 'Plan the money coming in and keep track of paydays.',
  },
  accounts: {
    id: 'accounts',
    label: 'Accounts & Net Worth',
    shortLabel: 'Accounts',
    title: 'Accounts & Net Worth',
    description: 'A clear view of what you own and what you owe.',
  },
  bills: {
    id: 'bills',
    label: 'Bills & Reminders',
    shortLabel: 'Bills',
    title: 'Bills & Subscriptions',
    description: 'Stay ahead of due dates, subscriptions and recurring payments.',
  },
  goals: {
    id: 'goals',
    label: 'Savings Goals',
    shortLabel: 'Goals',
    title: 'Savings Goals',
    description: 'Small, consistent steps make big goals possible.',
  },
  emergency: {
    id: 'emergency',
    label: 'Emergency Fund',
    shortLabel: 'Emergency',
    title: 'Emergency Fund',
    description: 'Build a cushion that turns surprises into inconveniences.',
  },
  debt: {
    id: 'debt',
    label: 'Debt Payoff',
    shortLabel: 'Debt',
    title: 'Debt Payoff',
    description: 'Compare snowball and avalanche, then follow your plan.',
  },
  calendar: {
    id: 'calendar',
    label: 'Money Calendar',
    shortLabel: 'Calendar',
    title: 'Money Calendar',
    description: 'See bills, paydays, renewals and goals by date.',
  },
  sip: {
    id: 'sip',
    label: 'SIP Planner',
    shortLabel: 'SIP',
    title: 'SIP Investment Planner',
    description: 'Estimate how regular monthly investing could grow over time.',
  },
  insurance: {
    id: 'insurance',
    label: 'Life Insurance',
    shortLabel: 'Insurance',
    title: 'Life Insurance Planner',
    description: 'Track policies, premiums and renewals — and estimate your cover gap.',
  },
  reports: {
    id: 'reports',
    label: 'Reports & Insights',
    shortLabel: 'Reports',
    title: 'Reports & Insights',
    description: 'Understand your spending and export your records.',
  },
  settings: {
    id: 'settings',
    label: 'Settings',
    shortLabel: 'Settings',
    title: 'Settings',
    description: 'Themes, preferences, notifications, backups and account.',
  },
};

export const NAV_GROUPS: NavGroup[] = [
  { label: 'Overview', items: [NAV_ITEMS.dashboard] },
  {
    label: 'Everyday money',
    items: [NAV_ITEMS.transactions, NAV_ITEMS.budget, NAV_ITEMS.envelopes, NAV_ITEMS.income, NAV_ITEMS.accounts],
  },
  {
    label: 'Plan ahead',
    items: [NAV_ITEMS.bills, NAV_ITEMS.goals, NAV_ITEMS.emergency, NAV_ITEMS.debt, NAV_ITEMS.calendar],
  },
  { label: 'Grow & protect', items: [NAV_ITEMS.sip, NAV_ITEMS.insurance, NAV_ITEMS.reports] },
];

export const MOBILE_TABS: PageId[] = ['dashboard', 'transactions', 'budget', 'bills', 'emergency'];

/* ------------------------------------------------------------------ */
/* Categories & frequencies                                            */
/* ------------------------------------------------------------------ */

export const EXPENSE_CATEGORIES = [
  'Housing',
  'Groceries',
  'Food',
  'Transport',
  'Utilities',
  'Shopping',
  'Health',
  'Education',
  'Entertainment',
  'Personal',
  'Insurance',
  'Loan EMI',
  'Subscriptions',
  'Travel',
  'Gifts & Donations',
  'Other',
];

export const INCOME_CATEGORIES = [
  'Salary',
  'Business',
  'Freelance',
  'Investments',
  'Rental',
  'Gift',
  'Other',
];

export function categoriesFor(type: TransactionType): string[] {
  return type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
}

export const BILL_CATEGORIES: BillCategory[] = [
  'Electricity',
  'Mobile',
  'Internet',
  'Rent',
  'Loan',
  'Insurance',
  'Subscription',
  'Custom',
];

export const BILL_FREQUENCIES: { value: BillFrequency; label: string; hint: string }[] = [
  { value: 'one-time', label: 'One-time', hint: 'Does not repeat' },
  { value: 'weekly', label: 'Weekly', hint: 'Every 7 days' },
  { value: 'monthly', label: 'Monthly', hint: 'Every month' },
  { value: 'quarterly', label: 'Quarterly', hint: 'Every 3 months' },
  { value: 'half-yearly', label: 'Half-yearly', hint: 'Every 6 months' },
  { value: 'yearly', label: 'Yearly', hint: 'Every 12 months' },
];

export const INSURANCE_FREQUENCIES: { value: InsuranceFrequency; label: string; perYear: number }[] = [
  { value: 'monthly', label: 'Monthly', perYear: 12 },
  { value: 'quarterly', label: 'Quarterly', perYear: 4 },
  { value: 'half-yearly', label: 'Half-yearly', perYear: 2 },
  { value: 'yearly', label: 'Yearly', perYear: 1 },
  { value: 'single', label: 'Single premium', perYear: 0 },
];

export const POLICY_STATUSES: { value: PolicyStatus; label: string }[] = [
  { value: 'active', label: 'Active' },
  { value: 'lapsed', label: 'Lapsed' },
  { value: 'matured', label: 'Matured' },
  { value: 'cancelled', label: 'Cancelled' },
];

export const POLICY_TYPES: PolicyType[] = ['Term', 'Endowment', 'ULIP', 'Money-back', 'Whole life', 'Other'];

export const GOAL_PRIORITIES: { value: GoalPriority; label: string }[] = [
  { value: 'high', label: 'High priority' },
  { value: 'medium', label: 'Medium priority' },
  { value: 'low', label: 'Low priority' },
];

export const ASSET_KINDS = [
  'Savings account',
  'Current account',
  'Cash',
  'Fixed deposit',
  'Investment / Mutual funds',
  'Retirement / PF',
  'Property',
  'Other asset',
];

export const LIABILITY_KINDS = [
  'Credit card',
  'Home loan',
  'Personal loan',
  'Education loan',
  'Vehicle loan',
  'Other liability',
];

export const ENVELOPE_SUGGESTIONS = [
  'Groceries',
  'Eating out',
  'Transport',
  'Shopping',
  'Entertainment',
  'Personal care',
  'Household help',
  'Kids',
  'Gifts',
  'Miscellaneous',
];

/* ------------------------------------------------------------------ */
/* Currencies & locales                                                */
/* ------------------------------------------------------------------ */

export const CURRENCIES: { code: string; label: string; hint: string }[] = [
  { code: 'INR', label: 'Indian Rupee (INR)', hint: '₹' },
  { code: 'USD', label: 'US Dollar (USD)', hint: '$' },
  { code: 'EUR', label: 'Euro (EUR)', hint: '€' },
  { code: 'GBP', label: 'British Pound (GBP)', hint: '£' },
  { code: 'AED', label: 'UAE Dirham (AED)', hint: 'د.إ' },
  { code: 'AUD', label: 'Australian Dollar (AUD)', hint: 'A$' },
  { code: 'CAD', label: 'Canadian Dollar (CAD)', hint: 'C$' },
  { code: 'SGD', label: 'Singapore Dollar (SGD)', hint: 'S$' },
];

export const LOCALES: { code: string; label: string }[] = [
  { code: 'en-IN', label: 'India — 1,00,000' },
  { code: 'en-US', label: 'United States — 100,000' },
  { code: 'en-GB', label: 'United Kingdom — 100,000' },
  { code: 'en-AU', label: 'Australia — 100,000' },
  { code: 'en-SG', label: 'Singapore — 100,000' },
];

/* ------------------------------------------------------------------ */
/* Bounds used by calculators and the normaliser                        */
/* ------------------------------------------------------------------ */

export const LIMITS = {
  sipYears: { min: 1, max: 40 },
  sipReturn: { min: 0, max: 30 },
  sipStepUp: { min: 0, max: 30 },
  leadDays: { min: 0, max: 60 },
  amountMax: 9_999_999_999,
  premiumLeadDaysMax: 60,
  renewalWindowMin: 30,
} as const;
