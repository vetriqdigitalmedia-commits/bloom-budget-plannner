import { useId } from 'react';

/** Bloom's flower mark: five overlapping petals in a rounded gradient tile. */
export function BloomMark({ size = 38 }: { size?: number }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" className="bloom-mark">
      <defs>
        <linearGradient id={`bloom-bg-${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="var(--mark-from)" />
          <stop offset="100%" stopColor="var(--mark-to)" />
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="12" fill={`url(#bloom-bg-${id})`} />
      <g fill="#fff" fillOpacity="0.94">
        <ellipse cx="20" cy="11.4" rx="4.4" ry="6.8" />
        <ellipse cx="20" cy="11.4" rx="4.4" ry="6.8" transform="rotate(72 20 20)" />
        <ellipse cx="20" cy="11.4" rx="4.4" ry="6.8" transform="rotate(144 20 20)" />
        <ellipse cx="20" cy="11.4" rx="4.4" ry="6.8" transform="rotate(216 20 20)" />
        <ellipse cx="20" cy="11.4" rx="4.4" ry="6.8" transform="rotate(288 20 20)" />
      </g>
      <circle cx="20" cy="20" r="3.7" fill="#FFD166" />
    </svg>
  );
}

export function BloomLogo({ compact = false, subtitle = true }: { compact?: boolean; subtitle?: boolean }) {
  return (
    <span className={compact ? 'brand brand-compact' : 'brand'}>
      <BloomMark size={compact ? 34 : 40} />
      <span className="brand-text">
        <span className="brand-name">Bloom</span>
        {subtitle && <span className="brand-tag">Smart Budget Planner</span>}
      </span>
    </span>
  );
}

/**
 * Small studio credit shown alongside Bloom. Renders the exact, contiguous text
 * "Powered by VETRIQ Digital" in the DOM for every prefix variant.
 */
export function VetriqCredit({ className, prefix = 'Powered by' }: { className?: string; prefix?: string }) {
  return (
    <span className={className ? `vetriq-credit ${className}` : 'vetriq-credit'}>
      {prefix ? `${prefix} ` : null}
      <strong className="vetriq-name">VETRIQ Digital</strong>
    </span>
  );
}

/** Compact VETRIQ Digital signature for the bottom of the sidebar and drawer. */
export function VetriqBadge({ compact = false }: { compact?: boolean }) {
  return (
    <div className={compact ? 'vetriq-badge vetriq-badge-compact' : 'vetriq-badge'} title="Powered by VETRIQ Digital">
      <span className="vetriq-glyph" aria-hidden="true">V</span>
      <span className="vetriq-badge-text">
        <small>Powered by</small>
        <strong>VETRIQ Digital</strong>
      </span>
    </div>
  );
}
