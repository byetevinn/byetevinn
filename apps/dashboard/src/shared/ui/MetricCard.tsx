import type { MetricId, MetricValue } from '@byetevinn/contracts';
import { formatMetricValue } from '../data/metrics-helpers.js';
import { metricLabel, tr, type Lang } from '../i18n/i18n.js';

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

  return (
    <article
      className="rounded-lg border p-4 transition-colors"
      style={{
        backgroundColor: 'var(--surface)',
        borderColor: 'var(--border)',
      }}
    >
      <div className="flex items-start justify-between gap-2">
        <h3 className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
          {metricLabel(lang, id)}
        </h3>
        <span
          className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px]"
          style={{
            borderColor: 'var(--border)',
            color:
              formatted.kind === 'partial'
                ? 'var(--warning)'
                : formatted.kind === 'observed'
                  ? 'var(--accent)'
                  : 'var(--text-muted)',
          }}
          title={tr(lang, statusKey)}
        >
          <span aria-hidden="true">{symbol}</span>
          <span>{tr(lang, statusKey)}</span>
        </span>
      </div>
      <p className="mt-2 text-2xl font-semibold tabular-nums" style={{ color: 'var(--text)' }}>
        {formatted.text}
      </p>
      {subtitle && (
        <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
          {subtitle}
        </p>
      )}
    </article>
  );
}
