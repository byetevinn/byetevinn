import type { PublicDataset } from '@byetevinn/contracts';
import { formatDate, tr, type Lang } from '../../shared/i18n/i18n.js';

interface MethodologyPageProps {
  dataset: PublicDataset;
  lang: Lang;
}

export function MethodologyPage({ dataset, lang }: MethodologyPageProps) {
  const { sync } = dataset;
  return (
    <div className="space-y-6">
      <h2 className="text-lg font-semibold">{tr(lang, 'nav.methodology')}</h2>

      <section
        className="rounded-lg border p-4 space-y-2 text-xs"
        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      >
        <h3 className="text-sm font-semibold">{tr(lang, 'svg.alt.status')}</h3>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div>
            <span style={{ color: 'var(--text-muted)' }}>{tr(lang, 'sync.lastFull')}: </span>
            <span className="tabular-nums">
              {sync.lastFullSyncAt ? formatDate(lang, sync.lastFullSyncAt) : tr(lang, 'sync.never')}
            </span>
          </div>
          <div>
            <span style={{ color: 'var(--text-muted)' }}>{tr(lang, 'sync.lastChange')}: </span>
            <span className="tabular-nums">
              {sync.lastChangeAt ? formatDate(lang, sync.lastChangeAt) : tr(lang, 'sync.never')}
            </span>
          </div>
          <div>
            <span style={{ color: 'var(--text-muted)' }}>Schema / Methodology: </span>
            <span>
              v{dataset.schemaVersion} / {dataset.methodologyVersion}
            </span>
          </div>
          <div>
            <span style={{ color: 'var(--text-muted)' }}>Scope / Timezone: </span>
            <span>
              {dataset.dataScope} · {dataset.displayTimezone}
            </span>
          </div>
        </div>
      </section>

      <section
        className="overflow-x-auto rounded-lg border p-4"
        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      >
        <h3 className="mb-3 text-sm font-semibold">{tr(lang, 'coverage.title')}</h3>
        <table className="w-full text-left text-xs tabular-nums">
          <thead>
            <tr style={{ borderBottom: '1px solid var(--border)', color: 'var(--text-muted)' }}>
              <th className="py-2 pr-4">Source</th>
              <th className="py-2 pr-4">Status</th>
              <th className="py-2 pr-4">From</th>
              <th className="py-2">To</th>
            </tr>
          </thead>
          <tbody>
            {dataset.coverage.map((c) => (
              <tr key={c.source} style={{ borderBottom: '1px solid var(--border)' }}>
                <td className="py-2 pr-4 font-medium">{c.source}</td>
                <td className="py-2 pr-4">{c.status}</td>
                <td className="py-2 pr-4">{c.from ?? '—'}</td>
                <td className="py-2">{c.to ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
