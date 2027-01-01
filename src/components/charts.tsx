import { useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react';
import { cx } from './ui';

export const CHART_COLORS = [
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
  'var(--chart-6)',
  'var(--chart-7)',
  'var(--chart-8)',
];

export function chartColor(index: number): string {
  return CHART_COLORS[index % CHART_COLORS.length];
}

function niceMax(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 1;
  const magnitude = Math.pow(10, Math.floor(Math.log10(value)));
  const normalized = value / magnitude;
  const step = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 2.5 ? 2.5 : normalized <= 5 ? 5 : 10;
  return step * magnitude;
}

/* ------------------------------------------------------------------ */
/* Grouped bar chart                                                   */
/* ------------------------------------------------------------------ */

export interface BarSeries {
  key: string;
  label: string;
  color: string;
}

export interface BarDatum {
  label: string;
  /** Long label for the tooltip, e.g. "December 2026". */
  fullLabel?: string;
  values: Record<string, number>;
}

export function GroupedBarChart({
  data,
  series,
  formatValue,
  formatAxis,
  height = 270,
  ariaLabel,
  emptyMessage = 'No data to chart yet.',
}: {
  data: BarDatum[];
  series: BarSeries[];
  formatValue: (value: number) => string;
  formatAxis?: (value: number) => string;
  height?: number;
  ariaLabel: string;
  emptyMessage?: string;
}) {
  const [active, setActive] = useState<number | null>(null);
  const W = 720;
  const H = height;
  const left = 58;
  const right = 14;
  const top = 16;
  const bottom = 36;
  const plotW = W - left - right;
  const plotH = H - top - bottom;

  const maxValue = useMemo(() => {
    let max = 0;
    for (const item of data) for (const s of series) max = Math.max(max, item.values[s.key] ?? 0);
    return max;
  }, [data, series]);

  if (data.length === 0) {
    return <div className="chart-empty">{emptyMessage}</div>;
  }

  const max = niceMax(maxValue);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);
  const groupW = plotW / data.length;
  const innerW = Math.min(groupW * 0.62, 54);
  const barW = innerW / series.length;
  const axisFormat = formatAxis ?? formatValue;
  const showEvery = data.length > 8 ? 2 : 1;
  const y = (value: number) => top + plotH * (1 - value / max);
  const activeDatum = active !== null ? data[active] : null;
  const activeX = active !== null ? left + (active + 0.5) * groupW : 0;
  const tooltipAlign = active === null ? 'center' : active <= 0 ? 'left' : active >= data.length - 1 ? 'right' : 'center';

  return (
    <div className="chart chart-bars">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="chart-svg"
        role="group"
        aria-label={ariaLabel}
        preserveAspectRatio="xMidYMid meet"
        onMouseLeave={() => setActive(null)}
      >
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={left} x2={W - right} y1={y(tick)} y2={y(tick)} className="chart-grid" />
            <text x={left - 10} y={y(tick) + 4} textAnchor="end" className="chart-axis-text">
              {axisFormat(tick)}
            </text>
          </g>
        ))}
        {data.map((item, index) => {
          const groupX = left + index * groupW;
          const isActive = active === index;
          const startX = groupX + (groupW - innerW) / 2;
          return (
            <g
              key={`${item.label}-${index}`}
              tabIndex={0}
              role="img"
              aria-label={`${item.fullLabel ?? item.label}: ${series.map((s) => `${s.label} ${formatValue(item.values[s.key] ?? 0)}`).join(', ')}`}
              onMouseEnter={() => setActive(index)}
              onFocus={() => setActive(index)}
              onBlur={() => setActive((current) => (current === index ? null : current))}
              className="chart-bar-group"
            >
              <rect
                x={groupX}
                y={top}
                width={groupW}
                height={plotH}
                className={cx('chart-hover-band', isActive && 'is-active')}
              />
              {series.map((s, sIndex) => {
                const value = Math.max(0, item.values[s.key] ?? 0);
                const barH = (value / max) * plotH;
                const barX = startX + sIndex * barW;
                return (
                  <rect
                    key={s.key}
                    x={barX + 1}
                    y={top + plotH - barH}
                    width={Math.max(1, barW - 2)}
                    height={Math.max(0, barH)}
                    rx={Math.min(4, barW / 3)}
                    fill={s.color}
                    className={cx('chart-bar', isActive && 'is-active')}
                  />
                );
              })}
              {index % showEvery === 0 && (
                <text x={groupX + groupW / 2} y={H - 12} textAnchor="middle" className="chart-axis-text chart-x-label">
                  {item.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {activeDatum && active !== null && (
        <div
          className={cx('chart-tooltip', `tooltip-${tooltipAlign}`)}
          style={{ left: `${(activeX / W) * 100}%` }}
          role="status"
        >
          <div className="tooltip-title">{activeDatum.fullLabel ?? activeDatum.label}</div>
          {series.map((s) => (
            <div className="tooltip-row" key={s.key}>
              <span className="legend-dot" style={{ background: s.color }} />
              <span className="tooltip-name">{s.label}</span>
              <strong>{formatValue(activeDatum.values[s.key] ?? 0)}</strong>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Donut chart                                                         */
/* ------------------------------------------------------------------ */

export interface DonutSegment {
  label: string;
  value: number;
  color?: string;
}

/** Groups tiny segments into "Other" so legends stay readable. */
export function groupOther(segments: DonutSegment[], max = 5): DonutSegment[] {
  const sorted = segments.filter((s) => s.value > 0).sort((a, b) => b.value - a.value);
  if (sorted.length <= max) return sorted;
  const head = sorted.slice(0, max);
  const tail = sorted.slice(max);
  const otherValue = tail.reduce((sum, item) => sum + item.value, 0);
  return [...head, { label: 'Other', value: otherValue }];
}

export function DonutChart({
  segments,
  formatValue,
  centerLabel = 'Total',
  ariaLabel,
  emptyMessage = 'Nothing to show yet.',
  size = 196,
}: {
  segments: DonutSegment[];
  formatValue: (value: number) => string;
  centerLabel?: string;
  ariaLabel: string;
  emptyMessage?: string;
  size?: number;
}) {
  const [active, setActive] = useState<number | null>(null);
  const clean = segments.map((s, index) => ({ ...s, color: s.color ?? chartColor(index), value: Math.max(0, s.value) })).filter((s) => s.value > 0);
  const total = clean.reduce((sum, s) => sum + s.value, 0);

  if (clean.length === 0 || total <= 0) {
    return <div className="chart-empty">{emptyMessage}</div>;
  }

  const radius = 70;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  const arcs = clean.map((segment) => {
    const fraction = segment.value / total;
    const dash = fraction * circumference;
    const arc = { ...segment, fraction, dash, offset };
    offset += dash;
    return arc;
  });
  const activeSegment = active !== null ? arcs[active] : null;

  return (
    <div className="donut-layout" role="group" aria-label={ariaLabel}>
      <div className="donut-wrap" style={{ width: size, height: size }} onMouseLeave={() => setActive(null)}>
        <svg viewBox="0 0 180 180" width={size} height={size} aria-hidden="true" className="donut-svg">
          <circle cx="90" cy="90" r={radius} className="donut-track" fill="none" strokeWidth="18" />
          {arcs.map((arc, index) => (
            <circle
              key={arc.label}
              cx="90"
              cy="90"
              r={radius}
              fill="none"
              stroke={arc.color}
              strokeWidth={active === index ? 22 : 18}
              strokeDasharray={`${Math.max(0, arc.dash - 1.5)} ${circumference - Math.max(0, arc.dash - 1.5)}`}
              strokeDashoffset={-arc.offset}
              transform="rotate(-90 90 90)"
              className="donut-arc"
              onMouseEnter={() => setActive(index)}
            />
          ))}
        </svg>
        <div className="donut-center" aria-live="polite">
          <span className="donut-center-label">{activeSegment ? activeSegment.label : centerLabel}</span>
          <strong className="donut-center-value">{formatValue(activeSegment ? activeSegment.value : total)}</strong>
          {activeSegment && <span className="donut-center-sub">{Math.round(activeSegment.fraction * 100)}%</span>}
        </div>
      </div>
      <ul className="donut-legend">
        {arcs.map((arc, index) => (
          <li key={arc.label}>
            <button
              type="button"
              className={cx('legend-item', active === index && 'is-active')}
              onMouseEnter={() => setActive(index)}
              onMouseLeave={() => setActive(null)}
              onFocus={() => setActive(index)}
              onBlur={() => setActive((current) => (current === index ? null : current))}
              aria-pressed={active === index}
              aria-label={`${arc.label}: ${formatValue(arc.value)}, ${Math.round(arc.fraction * 100)} percent`}
            >
              <span className="legend-dot" style={{ background: arc.color }} aria-hidden="true" />
              <span className="legend-name">{arc.label}</span>
              <span className="legend-value">{formatValue(arc.value)}</span>
              <span className="legend-pct">{Math.round(arc.fraction * 100)}%</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Line / area chart                                                   */
/* ------------------------------------------------------------------ */

export interface LineSeries {
  name: string;
  color: string;
  values: number[];
  dashed?: boolean;
  fill?: boolean;
}

export function LineAreaChart({
  labels,
  series,
  formatValue,
  formatAxis,
  height = 280,
  ariaLabel,
  emptyMessage = 'No data to chart yet.',
}: {
  labels: string[];
  series: LineSeries[];
  formatValue: (value: number) => string;
  formatAxis?: (value: number) => string;
  height?: number;
  ariaLabel: string;
  emptyMessage?: string;
}) {
  const [active, setActive] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const W = 720;
  const H = height;
  const left = 62;
  const right = 16;
  const top = 18;
  const bottom = 36;
  const plotW = W - left - right;
  const plotH = H - top - bottom;
  const n = labels.length;

  const maxValue = useMemo(() => {
    let max = 0;
    for (const s of series) for (const v of s.values) max = Math.max(max, Number.isFinite(v) ? v : 0);
    return max;
  }, [series]);

  if (n === 0 || series.length === 0) {
    return <div className="chart-empty">{emptyMessage}</div>;
  }

  const max = niceMax(maxValue);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);
  const axisFormat = formatAxis ?? formatValue;
  const x = (index: number) => (n === 1 ? left + plotW / 2 : left + (index / (n - 1)) * plotW);
  const y = (value: number) => top + plotH * (1 - Math.max(0, value) / max);

  const tickIndices = useMemo(() => {
    if (n <= 8) return labels.map((_, index) => index);
    const count = 6;
    const set = new Set<number>();
    for (let i = 0; i < count; i += 1) set.add(Math.round((i * (n - 1)) / (count - 1)));
    return [...set].sort((a, b) => a - b);
  }, [labels, n]);

  const pickIndex = (clientX: number) => {
    const svg = svgRef.current;
    if (!svg || n === 0) return 0;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    const viewX = ((clientX - rect.left) / rect.width) * W;
    if (n === 1) return 0;
    const ratio = (viewX - left) / plotW;
    return Math.max(0, Math.min(n - 1, Math.round(ratio * (n - 1))));
  };

  const onMouseMove = (event: ReactMouseEvent<SVGSVGElement>) => setActive(pickIndex(event.clientX));
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft' || event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      setActive((current) => {
        if (event.key === 'Home') return 0;
        if (event.key === 'End') return n - 1;
        const base = current ?? (event.key === 'ArrowRight' ? -1 : n);
        return Math.max(0, Math.min(n - 1, base + (event.key === 'ArrowRight' ? 1 : -1)));
      });
    }
  };

  const activeX = active !== null ? x(active) : 0;
  const tooltipAlign = active === null || n === 1 ? 'center' : active === 0 ? 'left' : active === n - 1 ? 'right' : 'center';

  return (
    <div
      className="chart chart-line"
      tabIndex={0}
      role="figure"
      aria-label={`${ariaLabel}. Use the left and right arrow keys to inspect each point.`}
      onKeyDown={onKeyDown}
      onFocus={() => setActive((current) => current ?? Math.min(n - 1, 0))}
      onBlur={() => setActive(null)}
    >
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        className="chart-svg"
        preserveAspectRatio="xMidYMid meet"
        onMouseMove={onMouseMove}
        onMouseLeave={() => setActive(null)}
        aria-hidden="true"
      >
        <defs>
          {series.map((s, index) =>
            s.fill ? (
              <linearGradient key={s.name} id={`line-fill-${index}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={s.color} stopOpacity="0.28" />
                <stop offset="100%" stopColor={s.color} stopOpacity="0.02" />
              </linearGradient>
            ) : null,
          )}
        </defs>
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={left} x2={W - right} y1={y(tick)} y2={y(tick)} className="chart-grid" />
            <text x={left - 10} y={y(tick) + 4} textAnchor="end" className="chart-axis-text">
              {axisFormat(tick)}
            </text>
          </g>
        ))}
        {tickIndices.map((index) => (
          <text key={index} x={x(index)} y={H - 12} textAnchor="middle" className="chart-axis-text chart-x-label">
            {labels[index]}
          </text>
        ))}
        {series.map((s, sIndex) => {
          const points = s.values.map((value, index) => `${x(index).toFixed(2)},${y(value).toFixed(2)}`);
          if (points.length === 0) return null;
          const linePath = `M ${points.join(' L ')}`;
          const areaPath = `${linePath} L ${x(n - 1).toFixed(2)},${(top + plotH).toFixed(2)} L ${x(0).toFixed(2)},${(top + plotH).toFixed(2)} Z`;
          return (
            <g key={s.name}>
              {s.fill && n > 1 && <path d={areaPath} fill={`url(#line-fill-${sIndex})`} />}
              <path
                d={linePath}
                fill="none"
                stroke={s.color}
                strokeWidth={s.dashed ? 2 : 2.6}
                strokeDasharray={s.dashed ? '7 6' : undefined}
                strokeLinecap="round"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
              {n === 1 && <circle cx={x(0)} cy={y(s.values[0] ?? 0)} r={5} fill={s.color} stroke="var(--surface)" strokeWidth={2} />}
            </g>
          );
        })}
        {active !== null && (
          <g>
            <line x1={activeX} x2={activeX} y1={top} y2={top + plotH} className="chart-crosshair" />
            {series.map((s) => (
              <circle
                key={s.name}
                cx={activeX}
                cy={y(s.values[active] ?? 0)}
                r={5}
                fill={s.color}
                stroke="var(--surface)"
                strokeWidth={2.5}
              />
            ))}
          </g>
        )}
      </svg>
      {active !== null && (
        <div className={cx('chart-tooltip', `tooltip-${tooltipAlign}`)} style={{ left: `${(activeX / W) * 100}%` }} role="status">
          <div className="tooltip-title">{labels[active]}</div>
          {series.map((s) => (
            <div className="tooltip-row" key={s.name}>
              <span className="legend-dot" style={{ background: s.color }} />
              <span className="tooltip-name">{s.name}</span>
              <strong>{formatValue(s.values[active] ?? 0)}</strong>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Horizontal comparison bar (used in reports)                         */
/* ------------------------------------------------------------------ */

export function CompositionBar({
  parts,
  formatValue,
  ariaLabel,
}: {
  parts: { label: string; value: number; color: string }[];
  formatValue: (value: number) => string;
  ariaLabel: string;
}) {
  const total = parts.reduce((sum, p) => sum + Math.max(0, p.value), 0);
  if (total <= 0) return <div className="chart-empty">No balances recorded yet.</div>;
  return (
    <div className="composition" role="img" aria-label={ariaLabel}>
      <div className="composition-bar">
        {parts.map((part) => (
          <span
            key={part.label}
            style={{ width: `${(Math.max(0, part.value) / total) * 100}%`, background: part.color }}
            title={`${part.label}: ${formatValue(part.value)}`}
          />
        ))}
      </div>
      <ul className="composition-legend">
        {parts.map((part) => (
          <li key={part.label}>
            <span className="legend-dot" style={{ background: part.color }} aria-hidden="true" />
            <span className="legend-name">{part.label}</span>
            <strong>{formatValue(part.value)}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ChartLegend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <div className="chart-legend-row">
      {items.map((item) => (
        <span key={item.label} className="chart-legend-item">
          <span className="legend-dot" style={{ background: item.color }} aria-hidden="true" />
          {item.label}
        </span>
      ))}
    </div>
  );
}
