import type { AlignedRow } from '../data/comparison-engine.js';

/** One drawn series: A is solid, B dashed/translucent, both in the metric's semantic color. */
export interface ChartSeries {
  id: string;
  label: string;
  color: string;
  rows: readonly AlignedRow[];
  /** Unit shown next to every tooltip value (e.g. "commits", "lines"). */
  unit?: string;
  /** No published value at all in the selected periods: kept in the legend, flagged "n/a". */
  noData?: boolean;
}
