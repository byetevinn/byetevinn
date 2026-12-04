import { useState } from 'react';
import type { PublicDataset } from '@byetevinn/contracts';
import { formatNumber, metricLabel, tr, type Lang } from '../../shared/i18n/i18n.js';
import { MetricIcon } from '../../shared/ui/MetricIcon.js';

type Rec = PublicDataset['records'][number];

export function recordValueText(lang: Lang, r: Rec): string {
  if (r.status === 'suppressed') return '•••';
  if (r.value === null) return tr(lang, 'value.unavailable');
  return `${r.status === 'incomplete' ? '≥ ' : ''}${formatNumber(lang, r.value)}`;
}

/** Records of the collected history, selectable by window; ties are listed, not just counted. */
export function RecordsTable({ records, lang }: { records: PublicDataset['records']; lang: Lang }) {
  const [scope, setScope] = useState<string>('all');
  const scopes = Array.from(
    new Set(records.flatMap((r) => (r.window.kind === 'year' ? [String(r.window.year)] : []))),
  ).sort((a, b) => b.localeCompare(a));
  const shown = records.filter(
    (r) =>
      scope === 'all' ||
      (scope === 'history'
        ? r.window.kind === 'history'
        : String(r.window.kind === 'year' && r.window.year) === scope),
  );
  if (records.length === 0)
    return (
      <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
        {tr(lang, 'chart.noData')}
      </p>
    );
  return (
    <div className="space-y-2">
      <label className="flex w-fit flex-col gap-1 text-xs">
        <span style={{ color: 'var(--text-muted)' }}>{tr(lang, 'hist.scope')}</span>
        <select
          value={scope}
          onChange={(e) => setScope(e.target.value)}
          className="rounded border px-2 py-1.5 text-sm"
          style={{
            backgroundColor: 'var(--bg)',
            borderColor: 'var(--border)',
            color: 'var(--text)',
          }}
        >
          <option value="all">{tr(lang, 'hist.scopeAll')}</option>
          <option value="history">{tr(lang, 'filter.history')}</option>
          {scopes.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
      </label>
      <table className="w-full text-left text-xs tabular-nums">
        <thead>
          <tr style={{ borderBottom: '1px solid var(--border)', color: 'var(--text-muted)' }}>
            <th className="py-2 pr-4">{tr(lang, 'hist.scope')}</th>
            <th className="py-2 pr-4">{tr(lang, 'filter.metric')}</th>
            <th className="py-2 pr-4">{tr(lang, 'filter.granularity')}</th>
            <th className="py-2 pr-4">{tr(lang, 'hist.value')}</th>
            <th className="py-2">{tr(lang, 'hist.when')}</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((r, i) => (
            <tr key={`${r.metric}-${i}`} style={{ borderBottom: '1px solid var(--border)' }}>
              <td className="py-2 pr-4">
                {r.window.kind === 'year' ? r.window.year : tr(lang, 'filter.history')}
              </td>
              <td className="py-2 pr-4">
                <span className="inline-flex items-center gap-1.5">
                  <MetricIcon id={r.metric} />
                  <span>{metricLabel(lang, r.metric)}</span>
                </span>
              </td>
              <td className="py-2 pr-4">{tr(lang, `gran.${r.granularity}`)}</td>
              <td className="py-2 pr-4 font-semibold">
                {recordValueText(lang, r)}
                {r.status === 'incomplete' && (
                  <span className="block font-normal" style={{ color: 'var(--text-muted)' }}>
                    {tr(lang, 'records.incomplete')}
                  </span>
                )}
              </td>
              <td className="py-2">
                {r.periods[0] ?? '—'}
                {r.tieCount > 1 && (
                  <details>
                    <summary className="cursor-pointer">
                      +{r.tieCount - 1} {tr(lang, 'records.ties')}
                    </summary>
                    <ul>
                      {r.periods.slice(1).map((p) => (
                        <li key={p}>{p}</li>
                      ))}
                      {r.tieCount > r.periods.length && (
                        <li>{tr(lang, 'records.tiesTruncated')}</li>
                      )}
                    </ul>
                  </details>
                )}
                {!r.coverage.complete && (
                  <span className="block" style={{ color: 'var(--text-muted)' }}>
                    {tr(lang, 'hist.coverage')}: {r.coverage.from} → {r.coverage.to}
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
