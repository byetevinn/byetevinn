import { HelpTip } from '../../shared/ui/HelpTip.js';
import type { PublicDataset } from '@byetevinn/contracts';
import { LanguageIcon } from './LanguageIcon.js';
import { formatNumber, tr, type Lang } from '../../shared/i18n/i18n.js';

interface LanguagesPageProps {
  dataset: PublicDataset;
  lang: Lang;
}

const BAR_COLORS = [
  'var(--series-1)',
  'var(--accent)',
  'var(--institutional)',
  'var(--warning)',
  'var(--series-2)',
] as const;

export function LanguagesPage({ dataset, lang }: LanguagesPageProps) {
  const repoLangs = dataset.languages.filter((l) => l.basis === 'repository-bytes');
  const changeLangs = dataset.languages.filter((l) => l.basis === 'observed-changes');
  const coverage = dataset.coverage.find((c) => c.source === 'languages');

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold">
          {tr(lang, 'svg.section.languages')} <HelpTip lang={lang} topic="languages" />
        </h2>
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          {tr(lang, 'languages.note')}
        </p>
        {coverage && (
          <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
            {tr(lang, 'coverage.title')}: {tr(lang, `cov.status.${coverage.status}`)}
          </p>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {(
          [
            ['languages.repository', repoLangs],
            ['languages.changes', changeLangs],
          ] as const
        ).map(([titleKey, list]) => (
          <section
            key={titleKey}
            className="rounded-lg border p-4"
            style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
          >
            <h3 className="mb-3 text-sm font-semibold">{tr(lang, titleKey)}</h3>
            {list.length === 0 ? (
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
                {tr(lang, 'status.unavailable')}
              </p>
            ) : (
              <ul className="space-y-2.5 text-xs tabular-nums">
                {list.map((item, idx) => (
                  <li key={item.language} className="space-y-1">
                    <div className="flex justify-between">
                      <span className="inline-flex items-center gap-2 font-medium">
                        <LanguageIcon name={item.language} />
                        {item.language}
                      </span>
                      <span className="font-semibold">{formatNumber(lang, item.percent, 1)}%</span>
                    </div>
                    <div
                      className="h-2 w-full overflow-hidden rounded"
                      style={{ backgroundColor: 'var(--bg)' }}
                    >
                      <div
                        className="h-full rounded"
                        style={{
                          width: `${Math.min(100, item.percent)}%`,
                          backgroundColor: BAR_COLORS[idx % BAR_COLORS.length],
                        }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
