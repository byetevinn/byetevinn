import type { MetricId } from '@byetevinn/contracts';
import { metricSemanticColor } from '@byetevinn/design';
import type { ChartPref } from '../../app/providers/AppContext.js';
import { TimeSeriesChart } from '../../shared/charts/TimeSeriesChart.js';
import { metricLabel, tr, type Lang } from '../../shared/i18n/i18n.js';
import type { GroupMode } from '../../shared/data/metric-groups.js';
import { GroupNote } from './GroupNote.js';
import { SeriesStatsPanel } from './SeriesStatsPanel.js';
import type { SelectionSeries } from './multi-comparison.js';

interface Props {
  lang: Lang;
  series: readonly SelectionSeries[];
  mode: GroupMode;
  unavailable: readonly MetricId[];
  chart: ChartPref;
  theme: 'light' | 'dark';
  onChartTypeChange: (next: ChartPref) => void;
}

/** Multi-metric selection without A/B: one chart per series, so units never share an axis. */
export function SelectionSection({
  lang,
  series,
  mode,
  unavailable,
  chart,
  theme,
  onChartTypeChange,
}: Props) {
  return (
    <div className="space-y-4">
      <GroupNote
        lang={lang}
        mode={mode}
        included={series.find((s) => s.id === 'events')?.metrics ?? []}
        unavailable={unavailable}
      />
      {series.map((s) => {
        const title =
          s.id === 'events' ? tr(lang, 'multi.events') : metricLabel(lang, s.id as MetricId);
        return (
          <div key={s.id} className="space-y-3">
            {/* Totals of the series actually drawn (grouped sum or one metric), never of another metric. */}
            <SeriesStatsPanel
              lang={lang}
              metric={s.id === 'events' ? 'commitsObserved' : s.id}
              points={s.points}
              title={title}
            />
            <TimeSeriesChart
              lang={lang}
              title={title}
              data={s.points}
              chartType={chart}
              color={s.id === 'events' ? 'var(--accent)' : metricSemanticColor(s.id, theme)}
              onChartTypeChange={onChartTypeChange}
            />
          </div>
        );
      })}
    </div>
  );
}
