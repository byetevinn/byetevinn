import { METRIC_IDS, type MetricId } from '@byetevinn/contracts';
import type { GroupMode } from '../../shared/data/metric-groups.js';

const VALID = new Set<string>(METRIC_IDS);

export interface MultiState {
  metric: MetricId;
  /** Full multi-selection (>= 2 distinct ids). Empty = the classic single-metric state. */
  metrics: MetricId[];
  cmode: GroupMode;
}

/** Legacy `metric=` links keep working; `metrics=a,b` is validated, deduplicated and never partial. */
export function parseMulti(p: URLSearchParams, fallback: MetricId): MultiState {
  const raw = p.get('metric');
  const single = raw !== null && VALID.has(raw) ? (raw as MetricId) : null;
  const list = Array.from(
    new Set((p.get('metrics') ?? '').split(',').filter((id) => VALID.has(id))),
  ) as MetricId[];
  const cmode: GroupMode = p.get('cmode') === 'separate' ? 'separate' : 'grouped';
  if (list.length < 2) return { metric: single ?? fallback, metrics: [], cmode };
  const metric = single && list.includes(single) ? single : list[0]!;
  return { metric, metrics: [metric, ...list.filter((m) => m !== metric)], cmode };
}

export function serializeMulti(s: MultiState, defaultMetric: MetricId, p: URLSearchParams): void {
  if (s.metric !== defaultMetric) p.set('metric', s.metric);
  if (s.metrics.length >= 2) {
    p.set('metrics', s.metrics.join(','));
    if (s.cmode === 'separate') p.set('cmode', 'separate');
  }
}
