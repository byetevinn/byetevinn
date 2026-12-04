import type { CompareOutcome, CompareSide } from '../../shared/data/compare-selection.js';
import { formatNumber, tr, type Lang } from '../../shared/i18n/i18n.js';

const style = { backgroundColor: 'var(--surface)', borderColor: 'var(--border)' } as const;

function Side({ lang, name, side }: { lang: Lang; name: string; side: CompareSide }) {
  return (
    <div>
      <dt style={{ color: 'var(--text-muted)' }}>
        {name}: {side.label}
      </dt>
      <dd className="text-base font-semibold tabular-nums">
        {side.total === null ? tr(lang, 'value.unavailable') : formatNumber(lang, side.total)}
      </dd>
    </div>
  );
}

/** Both sides, the difference and — when the comparison is not valid — the explicit reason. */
export function ComparisonPanel({ lang, outcome }: { lang: Lang; outcome: CompareOutcome }) {
  const { a, b, result } = outcome;
  return (
    <section
      className="rounded-lg border px-4 py-3 text-xs"
      style={style}
      aria-label={tr(lang, 'cmp.title')}
    >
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
