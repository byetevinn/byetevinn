import type { MetricId } from '@byetevinn/contracts';
import { metricSemanticColor } from '@byetevinn/design';
import { ComparisonChart, type ChartSeries } from '../../shared/charts/ComparisonChart.js';
import { metricLabel, tr, type Lang } from '../../shared/i18n/i18n.js';
import type { ChartPref } from '../../app/providers/AppContext.js';
import { GroupNote } from './GroupNote.js';
import { ComparisonPanel } from './ComparisonPanel.js';
import type { MultiModel, SeriesModel } from './multi-comparison.js';

interface Props {
  lang: Lang;
  multi: MultiModel;
  chart: ChartPref;
  theme: 'light' | 'dark';
}

const nameOf = (lang: Lang, s: SeriesModel): string =>
  s.id === 'events' ? tr(lang, 'multi.events') : metricLabel(lang, s.id as MetricId);

/** Summary panel per series and one chart per unit: different units never share an axis. */
export function ComparisonSection({ lang, multi, chart, theme }: Props) {
  return (
    <div className="space-y-4">
      {multi.groups.length > 1 && (
        <p className="text-xs" style={{ color: 'var(--text-muted)' }} role="note">
          {tr(lang, 'multi.unitsSplit')}
        </p>
      )}
      <GroupNote
        lang={lang}
        mode={multi.mode}
        included={multi.groups[0]?.series.find((s) => s.id === 'events')?.metrics ?? []}
        unavailable={multi.unavailable}
      />
      {multi.groups
        .flatMap((g) => g.series)
        .map((s) => (
          <ComparisonPanel key={s.id} lang={lang} title={nameOf(lang, s)} model={s.model} />
        ))}
      {multi.groups.map((g) => {
        const series: ChartSeries[] = g.series.map((s) => ({
          id: s.id,
          label: nameOf(lang, s),
          color: s.id === 'events' ? 'var(--accent)' : metricSemanticColor(s.id, theme),
          rows: s.model.rows,
        }));
        const first = g.series[0]!.model.outcome;
        return (
          <ComparisonChart
            key={g.unit}
            lang={lang}
            title={series.map((s) => s.label).join(' · ')}
            series={series}
            chartType={chart}
            labelA={first.a.label}
            labelB={first.b.label}
          />
        );
      })}
    </div>
  );
}
