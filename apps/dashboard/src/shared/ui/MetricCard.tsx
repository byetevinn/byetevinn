import type { MetricId, MetricValue } from '@byetevinn/contracts';
import { formatMetricValue } from '../data/metrics-helpers.js';
import { metricLabel, tr, type Lang } from '../i18n/i18n.js';
import { MetricIcon } from './MetricIcon.js';

interface MetricCardProps {
  lang: Lang;
  id: MetricId;
  value: MetricValue | undefined;
  subtitle?: string | undefined;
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

export function MetricCard({ lang, id, value, subtitle }: MetricCardProps) {
  const formatted = formatMetricValue(lang, id, value);
  const statusKey = BADGE_LABEL[formatted.kind] ?? 'status.unavailable';
  const symbol = BADGE_SYMBOL[formatted.kind] ?? '—';

  const statusText = tr(lang, statusKey);
  const showSubtitle =
    subtitle !== undefined &&
    subtitle !== '' &&
    !(formatted.kind === 'partial' && subtitle === statusText);

  return (
    <article
      className="flex min-h-[124px] flex-col justify-between rounded-lg border p-5 transition-colors"
      style={{
        backgroundColor: 'var(--surface)',
        borderColor: 'var(--border)',
      }}
    >
      <div>
        <h3
          className="flex items-start gap-2.5 text-sm font-medium leading-snug"
          style={{ color: 'var(--text-muted)' }}
        >
          <MetricIcon id={id} className="mt-0.5 h-5 w-5 shrink-0" />
          <span className="line-clamp-2">{metricLabel(lang, id)}</span>
        </h3>
        <p
          className="mt-3 text-[30px] font-semibold leading-none tracking-tight tabular-nums"
          style={{ color: 'var(--text)' }}
        >
          {formatted.text}
        </p>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs">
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
        {showSubtitle && (
          <span className="tabular-nums" style={{ color: 'var(--text-muted)' }}>
            {subtitle}
          </span>
        )}
      </div>
    </article>
  );
}
