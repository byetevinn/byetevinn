import type { PublicDataset } from '@byetevinn/contracts';
import type { UrlFilterState } from '../../app/providers/AppContext.js';
import {
  selectSeries,
  type RangeRequest,
  type RangeSelection,
} from '../../shared/data/range-selection.js';

export function requestOf(filters: UrlFilterState): RangeRequest {
  return {
    metric: filters.metric,
    granularity: filters.granularity,
    range: filters.range,
    year: filters.year,
    month: filters.month,
    from: filters.from,
    to: filters.to,
  };
}

/** The one selection every consumer (chart, table, CSV, JSON) derives from. */
export const selectionFor = (dataset: PublicDataset, filters: UrlFilterState): RangeSelection =>
  selectSeries(dataset, requestOf(filters));
