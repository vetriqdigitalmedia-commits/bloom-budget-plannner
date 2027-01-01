export interface FormatSettings {
  currency: string;
  locale: string;
}

const DEFAULT_SETTINGS: FormatSettings = { currency: 'INR', locale: 'en-IN' };

function clean(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Math.sign(value) * Number.EPSILON) * 100) / 100;
}

function safeFormatter(settings: FormatSettings, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const { currency, locale } = settings;
  try {
    return new Intl.NumberFormat(locale || 'en-IN', { style: 'currency', currency: currency || 'INR', ...options });
  } catch {
    try {
      return new Intl.NumberFormat('en-US', { style: 'currency', currency: currency || 'USD', ...options });
    } catch {
      return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', ...options });
    }
  }
}

/**
 * Formats an amount in the user's currency. Whole amounts omit decimals;
 * fractional amounts show up to two decimals. Pass `decimals` to force a count.
 */
export function formatMoney(
  value: number,
  settings: FormatSettings = DEFAULT_SETTINGS,
  options: { decimals?: number; compact?: boolean; sign?: boolean } = {},
): string {
  const rounded = clean(value);
  if (options.compact) {
    const formatter = safeFormatter(settings, {
      notation: 'compact',
      maximumFractionDigits: options.decimals ?? 1,
      minimumFractionDigits: 0,
    });
    const text = formatter.format(rounded);
    return options.sign && rounded > 0 ? `+${text}` : text;
  }
  const decimals = options.decimals ?? (Number.isInteger(rounded) ? 0 : 2);
  const formatter = safeFormatter(settings, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  const text = formatter.format(rounded);
  return options.sign && rounded > 0 ? `+${text}` : text;
}

/** Compact axis labels without trailing ".0". */
export function formatCompact(value: number, settings: FormatSettings = DEFAULT_SETTINGS): string {
  return formatMoney(value, settings, { compact: true });
}

export function formatNumber(value: number, locale = 'en-IN', maximumFractionDigits = 2): string {
  try {
    return new Intl.NumberFormat(locale, { maximumFractionDigits }).format(Number.isFinite(value) ? value : 0);
  } catch {
    return new Intl.NumberFormat('en-US', { maximumFractionDigits }).format(Number.isFinite(value) ? value : 0);
  }
}

/** `fraction` is a ratio: 0.245 → "25%" (or "24.5%" with one decimal). */
export function formatPercent(fraction: number, decimals = 0, withSign = false): string {
  if (!Number.isFinite(fraction)) return '—';
  const value = fraction * 100;
  const rounded = Number(value.toFixed(decimals));
  const sign = withSign && rounded > 0 ? '+' : '';
  return `${sign}${rounded.toFixed(decimals)}%`;
}

export function ratio(part: number, whole: number): number {
  if (!whole || !Number.isFinite(part) || !Number.isFinite(whole)) return 0;
  return part / whole;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function safeNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
  if (typeof value === 'string') {
    const parsed = Number(value.replace(/,/g, '').trim());
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function uid(prefix = ''): string {
  const random =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  return prefix ? `${prefix}-${random}` : random;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'B';
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${formatNumber(count, 'en-US', 0)} ${count === 1 ? singular : plural}`;
}

export function titleCase(value: string): string {
  return value ? value.charAt(0).toUpperCase() + value.slice(1) : value;
}

/** Money input helper: blank or invalid → null. */
export function parseMoneyInput(value: string): number | null {
  const cleaned = value.replace(/[^0-9.]/g, '');
  if (!cleaned) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}
