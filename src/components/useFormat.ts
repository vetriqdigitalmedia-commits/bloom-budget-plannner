import { useMemo } from 'react';
import { useBloom } from '../store/BloomProvider';
import { formatCompact, formatMoney, formatPercent } from '../lib/format';

export interface FormatHelpers {
  settings: { currency: string; locale: string };
  money: (value: number, options?: { decimals?: number; compact?: boolean; sign?: boolean }) => string;
  compact: (value: number) => string;
  pct: (fraction: number, decimals?: number) => string;
}

/** Money/percent formatters bound to the workspace currency and locale. */
export function useFormat(): FormatHelpers {
  const { state } = useBloom();
  const { currency, locale } = state.settings;
  const settings = useMemo(() => ({ currency, locale }), [currency, locale]);
  return useMemo(
    () => ({
      settings,
      money: (value, options) => formatMoney(value, settings, options),
      compact: (value) => formatCompact(value, settings),
      pct: (fraction, decimals = 0) => formatPercent(fraction, decimals),
    }),
    [settings],
  );
}
