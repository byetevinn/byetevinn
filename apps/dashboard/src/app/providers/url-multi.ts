import { METRIC_IDS, type MetricId } from '@byetevinn/contracts';
import type { GroupMode } from '../../shared/data/metric-groups.js';

const VALID = new Set<string>(METRIC_IDS);

export interface MultiState {
  metric: MetricId;
  /** Full multi-selection (>= 2 distinct ids). Empty = the classic single-metric state. */
  metrics: MetricId[];
  cmode: GroupMode;
  /** Explicit empty selection (`metrics=none`): no metric is chosen on the user's behalf. */
  noMetric: boolean;
}

/** Legacy `metric=` links keep working; `metrics=a,b` is validated, deduplicated and never partial. */
export function parseMulti(p: URLSearchParams, fallback: MetricId): MultiState {
  const cmode: GroupMode = p.get('cmode') === 'separate' ? 'separate' : 'grouped';
  const raw = p.get('metric');
  const single = raw !== null && VALID.has(raw) ? (raw as MetricId) : null;
  if (p.get('metrics') === 'none') return { metric: fallback, metrics: [], cmode, noMetric: true };
  const list = Array.from(
    new Set((p.get('metrics') ?? '').split(',').filter((id) => VALID.has(id))),
  ) as MetricId[];
  if (list.length < 2) return { metric: single ?? fallback, metrics: [], cmode, noMetric: false };
  const metric = single && list.includes(single) ? single : list[0]!;
  return { metric, metrics: [metric, ...list.filter((m) => m !== metric)], cmode, noMetric: false };
}

export function serializeMulti(s: MultiState, defaultMetric: MetricId, p: URLSearchParams): void {
  if (s.noMetric) {
    p.set('metrics', 'none');
    return;
  }
  if (s.metric !== defaultMetric) p.set('metric', s.metric);
  if (s.metrics.length >= 2) {
    p.set('metrics', s.metrics.join(','));
    if (s.cmode === 'separate') p.set('cmode', 'separate');
  }
}
