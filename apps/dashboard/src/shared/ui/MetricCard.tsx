import type { MetricId, MetricValue } from '@byetevinn/contracts';
import { getMetricVisual } from '@byetevinn/design';
import type { CSSProperties, PointerEvent } from 'react';
import { useOptionalTheme } from '../../app/providers/AppContext.js';
import { formatMetricValue } from '../data/metrics-helpers.js';
import { metricLabel, tr, type Lang } from '../i18n/i18n.js';
import { MetricIcon } from './MetricIcon.js';
import { useAnimatedNumber } from './useAnimatedNumber.js';

interface MetricCardProps {
  lang: Lang;
  id: MetricId;
  value: MetricValue | undefined;
  subtitle?: string | undefined;
  /** The selector already says "period in progress" once for the whole scope: no per-card badge. */
  sharedOpen?: boolean;
}

const BADGE_LABEL: Record<string, string> = {
  observed: 'status.observed',
  zero: 'status.zero',
  partial: 'status.partial',
  incomplete: 'status.partial',
  unavailable: 'status.unavailable',
  suppressed: 'status.suppressed',
  future: 'status.future',
};

const BADGE_SYMBOL: Record<string, string> = {
  observed: '●',
  zero: '○',
  partial: '◐',
  incomplete: '◐',
  unavailable: '—',
  suppressed: '•••',
  future: '◌',
};

/** Moves the local reflection with the mouse: custom properties only, no React state, no global listener. */
function trackReflection(e: PointerEvent<HTMLElement>): void {
  if (e.pointerType !== 'mouse') return;
  const r = e.currentTarget.getBoundingClientRect();
  e.currentTarget.style.setProperty('--mx', `${e.clientX - r.left}px`);
  e.currentTarget.style.setProperty('--my', `${e.clientY - r.top}px`);
}

export function MetricCard({ lang, id, value, subtitle, sharedOpen = false }: MetricCardProps) {
  const theme = useOptionalTheme();
  const tint = getMetricVisual(id).color[theme];
  const final = formatMetricValue(lang, id, value);
  // Numeric values count from the one on screen to the real one; any other state shows at once.
  const counted = useAnimatedNumber(final.raw);
  const formatted =
    value && final.raw !== null && counted !== null && counted !== final.raw
      ? formatMetricValue(lang, id, { ...value, value: counted } as MetricValue)
      : final;
  const statusKey = BADGE_LABEL[formatted.kind] ?? 'status.unavailable';
  const symbol = BADGE_SYMBOL[formatted.kind] ?? '—';

  const statusText = tr(lang, statusKey);
  const showSubtitle = subtitle !== undefined && subtitle !== '';
  // Routine states (observed, zero shown as "0", shared open period) are not repeated per card; only
  // individual exceptions keep their badge: n/a, suppressed, future and a partial that is not the open period.
  const partial = formatted.kind === 'partial' || formatted.kind === 'incomplete';
  const showBadge =
    formatted.kind === 'unavailable' ||
    formatted.kind === 'suppressed' ||
    formatted.kind === 'future' ||
    (partial && !sharedOpen);

  return (
    <article
      className="ui-kpi flex min-h-[124px] flex-col justify-between rounded-lg border p-5"
      onPointerMove={trackReflection}
      style={{ borderColor: 'var(--border)', '--kpi-tint': tint } as CSSProperties}
    >
      <div>
        <h3
          className="flex items-start gap-2.5 text-sm font-medium leading-snug"
          style={{ color: 'var(--text-muted)' }}
        >
          <span className="ui-kpi-icon" aria-hidden="true">
            <MetricIcon id={id} className="h-5 w-5 shrink-0" />
          </span>
          <span className="line-clamp-2">{metricLabel(lang, id)}</span>
        </h3>
        <p
          className="mt-3 text-[30px] font-semibold leading-none tracking-tight tabular-nums"
          style={{ color: 'var(--text)' }}
          data-final={final.text}
        >
          {formatted.text}
        </p>
      </div>
      <div className="mt-3 flex min-h-4 flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs">
        {showBadge && (
          <span
            className="inline-flex shrink-0 items-center gap-1 font-medium"
            style={{
              color:
                formatted.kind === 'partial'
                  ? 'var(--warning)'
                  : formatted.kind === 'observed'
                    ? 'var(--accent)'
                    : 'var(--text-muted)',
            }}
            title={statusText}
          >
            <span aria-hidden="true">{symbol}</span>
            <span>{statusText}</span>
          </span>
        )}
        {showSubtitle && (
          <span className="tabular-nums" style={{ color: 'var(--text-muted)' }}>
            {subtitle}
          </span>
        )}
      </div>
    </article>
  );
}
