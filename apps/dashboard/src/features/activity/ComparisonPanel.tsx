import type { MetricId } from '@byetevinn/contracts';
import type { CompareOutcome, CompareSide } from '../../shared/data/compare-selection.js';
import type { SeriesGranularity } from '../../shared/data/range-selection.js';
import { formatNumber, metricLabel, tr, type Lang } from '../../shared/i18n/i18n.js';

const style = { backgroundColor: 'var(--surface)', borderColor: 'var(--border)' } as const;

const covKey = (c: CompareSide['coverage']): string =>
  c === 'exact' ? 'range.cov.exact' : c === 'partial' ? 'range.cov.partial' : 'range.cov.none';

function Side({ lang, name, side }: { lang: Lang; name: string; side: CompareSide }) {
  return (
    <div>
      <dt style={{ color: 'var(--text-muted)' }}>
        {name}: {side.label}
      </dt>
      <dd className="text-base font-semibold tabular-nums">
        {side.total === null ? tr(lang, 'value.unavailable') : formatNumber(lang, side.total)}
      </dd>
      <dd style={{ color: 'var(--text-muted)' }}>{tr(lang, covKey(side.coverage))}</dd>
    </div>
  );
}

/** Both sides, the difference and — when the comparison is not valid — the explicit reason. */
export function ComparisonPanel({
  lang,
  metric,
  granularity,
  outcome,
}: {
  lang: Lang;
  metric: MetricId;
  granularity: SeriesGranularity;
  outcome: CompareOutcome;
}) {
  const { a, b, result } = outcome;
  const granKey =
    granularity === 'day'
      ? 'filter.day'
      : granularity === 'year'
        ? 'filter.yearGran'
        : 'filter.month';
  return (
    <section
      className="rounded-lg border px-4 py-3 text-xs"
      style={style}
      aria-label={tr(lang, 'cmp.title')}
    >
      <p className="mb-2 font-medium" style={{ color: 'var(--text-muted)' }}>
        {tr(lang, 'cmp.title')} — {metricLabel(lang, metric)} ({tr(lang, granKey)})
      </p>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Side lang={lang} name="A" side={a} />
        <Side lang={lang} name="B" side={b} />
        <div>
          <dt style={{ color: 'var(--text-muted)' }}>Δ (A − B)</dt>
          <dd className="text-base font-semibold tabular-nums">
            {result.comparable && result.delta !== null
              ? `${result.delta >= 0 ? '+' : ''}${formatNumber(lang, result.delta)}`
              : tr(lang, 'status.unavailable')}
          </dd>
        </div>
        <div>
          <dt style={{ color: 'var(--text-muted)' }}>%</dt>
          <dd className="text-base font-semibold tabular-nums">
            {result.comparable && result.ratioPercent !== null
              ? `${result.ratioPercent >= 0 ? '+' : ''}${formatNumber(lang, result.ratioPercent, 1)}%`
              : tr(lang, 'status.unavailable')}
          </dd>
        </div>
      </dl>
      {!result.comparable && (
        <p className="mt-2" style={{ color: 'var(--text-muted)' }} role="status">
          {tr(lang, `cmp.reason.${result.reason ?? 'unavailable'}`)}
        </p>
      )}
    </section>
  );
}
