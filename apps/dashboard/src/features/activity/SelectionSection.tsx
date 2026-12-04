import type { MetricId } from '@byetevinn/contracts';
import { metricSemanticColor } from '@byetevinn/design';
import type { ChartPref } from '../../app/providers/AppContext.js';
import { TimeSeriesChart } from '../../shared/charts/TimeSeriesChart.js';
import { metricLabel, tr, type Lang } from '../../shared/i18n/i18n.js';
import type { SelectionSeries } from './multi-comparison.js';

interface Props {
  lang: Lang;
  series: readonly SelectionSeries[];
  chart: ChartPref;
  theme: 'light' | 'dark';
  onChartTypeChange: (next: ChartPref) => void;
}

/** Multi-metric selection without A/B: one chart per series, so units never share an axis. */
export function SelectionSection({ lang, series, chart, theme, onChartTypeChange }: Props) {
  return (
    <div className="space-y-4">
      {series.map((s) => (
        <TimeSeriesChart
          key={s.id}
          lang={lang}
          title={s.id === 'events' ? tr(lang, 'multi.events') : metricLabel(lang, s.id as MetricId)}
          data={s.points}
          chartType={chart}
          color={s.id === 'events' ? 'var(--accent)' : metricSemanticColor(s.id, theme)}
          onChartTypeChange={onChartTypeChange}
        />
      ))}
    </div>
  );
}
