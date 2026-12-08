import { HelpTip } from '../../shared/ui/HelpTip.js';
import type { PublicDataset } from '@byetevinn/contracts';
import { getAppVersion } from '../../shared/lib/app-version.js';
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
        className="space-y-2 rounded-lg border p-4 text-xs"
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
            <span style={{ color: 'var(--text-muted)' }}>{tr(lang, 'meth.schema')}: </span>
            <span>
              v{dataset.schemaVersion} / {dataset.methodologyVersion}
            </span>
          </div>
          <div>
            <span style={{ color: 'var(--text-muted)' }}>{tr(lang, 'meth.appVersion')}: </span>
            <span className="tabular-nums">v{getAppVersion()}</span>
          </div>
          <div>
            <span style={{ color: 'var(--text-muted)' }}>{tr(lang, 'meth.scopeTz')}: </span>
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
        <h3 className="mb-3 text-sm font-semibold">
          {tr(lang, 'coverage.title')} <HelpTip lang={lang} topic="scope" />
        </h3>
        <table className="w-full text-left text-xs tabular-nums">
          <thead>
            <tr style={{ borderBottom: '1px solid var(--border)', color: 'var(--text-muted)' }}>
              <th className="py-2 pr-4">{tr(lang, 'meth.source')}</th>
              <th className="py-2 pr-4">{tr(lang, 'meth.status')}</th>
              <th className="py-2 pr-4">{tr(lang, 'meth.from')}</th>
              <th className="py-2">{tr(lang, 'meth.to')}</th>
            </tr>
          </thead>
          <tbody>
            {dataset.coverage.map((c) => (
              <tr key={c.source} style={{ borderBottom: '1px solid var(--border)' }}>
                <td className="py-2 pr-4 font-medium">{tr(lang, `cov.source.${c.source}`)}</td>
                <td className="py-2 pr-4">{tr(lang, `cov.status.${c.status}`)}</td>
                <td className="py-2 pr-4">{c.from ?? '—'}</td>
                <td className="py-2">{c.to ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section
        className="space-y-2 rounded-lg border p-4 text-xs"
        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      >
        <h3 className="text-sm font-semibold">{tr(lang, 'meth.definitions')}</h3>
        <p style={{ color: 'var(--text-muted)' }}>{tr(lang, 'meth.defBody')}</p>
      </section>
    </div>
  );
}
