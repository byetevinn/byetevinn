import { ComparisonChart, type ChartSeries } from '../../shared/charts/ComparisonChart.js';
import { metricLabel, type Lang } from '../../shared/i18n/i18n.js';
import type { ChartPref } from '../../app/providers/AppContext.js';
import { GroupNote } from './GroupNote.js';
import { ComparisonPanel } from './ComparisonPanel.js';
import { axisName, panelTitle, seriesColors, unitLabel } from './group-labels.js';
import type { MultiModel } from './multi-comparison.js';

interface Props {
  lang: Lang;
  multi: MultiModel;
  chart: ChartPref;
  theme: 'light' | 'dark';
  onChartTypeChange: (next: ChartPref) => void;
}

/**
 * A/B with one or several metrics. Separate: one chart per metric. Grouped: the individual series of
 * one scale family together (A solid, B dashed). Every metric keeps its own totals panel; nothing is summed.
 */
export function ComparisonSection({ lang, multi, chart, theme, onChartTypeChange }: Props) {
  return (
    <div className="space-y-4">
      <GroupNote lang={lang} mode={multi.mode} unavailable={multi.unavailable} />
      {multi.groups.map((g) => {
        const colors = seriesColors(
          g.items.map((s) => s.id),
          theme,
        );
        const series: ChartSeries[] = g.items.map((s, i) => ({
          id: s.id,
          label: metricLabel(lang, s.id),
          color: colors[i]!,
          rows: s.model.rows,
          unit: unitLabel(lang, s.unit),
          noData: multi.unavailable.includes(s.id),
        }));
        const first = g.items[0]!;
        const { outcome } = first.model;
        return (
          <div key={g.key} className="space-y-3">
            <ComparisonChart
              lang={lang}
              title={g.items.length > 1 ? panelTitle(lang, g.panel) : series[0]!.label}
              axisLabel={axisName(lang, g.panel, first.unit)}
              series={series}
              chartType={chart}
              labelA={outcome.a.label}
              labelB={outcome.b.label}
              onChartTypeChange={onChartTypeChange}
            />
            {g.items.map((s) => (
              <ComparisonPanel
                key={s.id}
                lang={lang}
                title={metricLabel(lang, s.id)}
                model={s.model}
              />
            ))}
          </div>
        );
      })}
    </div>
  );
}
