import type { CompareSide } from '../../shared/data/compare-selection.js';
import type { ComparisonModel } from '../../shared/data/comparison-engine.js';
import { formatNumber, tr, type Lang } from '../../shared/i18n/i18n.js';

const style = { backgroundColor: 'var(--surface)', borderColor: 'var(--border)' } as const;

const covKey = (c: CompareSide['coverage']): string =>
  c === 'exact' ? 'range.cov.exact' : c === 'partial' ? 'range.cov.partial' : 'range.cov.none';

function Side({ lang, name, side }: { lang: Lang; name: string; side: CompareSide }) {
  return (
    <div>
      <dt style={{ color: 'var(--text-muted)' }}>
        {name}: {side.label || tr(lang, 'cmp.incompleteSide')}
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
  title,
  model,
}: {
  lang: Lang;
  title: string;
  model: ComparisonModel;
}) {
  const { a, b, result, granularity } = model.outcome;
  const { summary } = model;
  const signed = (n: number, d = 0): string => `${n >= 0 ? '+' : ''}${formatNumber(lang, n, d)}`;
  const noteKey = summary.ratioNote ? `cmp.note.${summary.ratioNote}` : null;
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
        {tr(lang, 'cmp.title')} — {title} ({tr(lang, granKey)})
      </p>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Side lang={lang} name="A" side={a} />
        <Side lang={lang} name="B" side={b} />
        <div>
          <dt style={{ color: 'var(--text-muted)' }}>Δ (A − B)</dt>
          <dd className="text-base font-semibold tabular-nums">
            {summary.totalDelta !== null
              ? signed(summary.totalDelta)
              : tr(lang, 'status.unavailable')}
          </dd>
        </div>
        <div>
          <dt style={{ color: 'var(--text-muted)' }}>%</dt>
          <dd className="text-base font-semibold tabular-nums">
            {summary.totalRatioPercent !== null
              ? `${signed(summary.totalRatioPercent, 1)}%`
              : tr(lang, 'status.unavailable')}
          </dd>
        </div>
      </dl>
      {summary.avg && (
        <p className="mt-2 tabular-nums" style={{ color: 'var(--text-muted)' }}>
          {tr(lang, 'cmp.avgTitle')}: A {formatNumber(lang, summary.avg.a, 2)} · B{' '}
          {formatNumber(lang, summary.avg.b, 2)} · Δ {signed(summary.avg.delta, 2)}
          {summary.avg.ratioPercent !== null ? ` (${signed(summary.avg.ratioPercent, 1)}%)` : ''}
        </p>
      )}
      {summary.durationMismatch && (
        <p className="mt-2" style={{ color: 'var(--text-muted)' }} role="status">
          {tr(lang, 'cmp.durationWarning')
            .replace('{a}', String(summary.days.a))
            .replace('{b}', String(summary.days.b))}
        </p>
      )}
      {noteKey && (
        <p className="mt-2" style={{ color: 'var(--text-muted)' }}>
          {tr(lang, noteKey)}
        </p>
      )}
      {summary.openPeriod && (
        <p className="mt-2" style={{ color: 'var(--text-muted)' }} role="status">
          {tr(lang, 'cmp.reason.open_period')}
        </p>
      )}
      {!result.comparable && !summary.durationMismatch && !summary.openPeriod && (
        <p className="mt-2" style={{ color: 'var(--text-muted)' }} role="status">
          {tr(lang, `cmp.reason.${result.reason ?? 'unavailable'}`)}
        </p>
      )}
    </section>
  );
}
