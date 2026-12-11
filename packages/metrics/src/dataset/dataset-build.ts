import {
  METRIC_IDS,
  PublicDatasetSchema,
  SCHEMA_VERSION,
  type MetricId,
  type Period,
  type PublicDataset,
} from '@byetevinn/contracts';
import { fullAggregate, type DayState } from '../aggregation/aggregate.js';
import { parseEvents, type AggregateOptions, type EventLike } from '../aggregation/buckets.js';
import { makeCtx, metricValue, sumRange, type Ctx } from '../indicators/cells.js';
import type { Coverage } from '../aggregation/coverage.js';
import { changeLanguages } from '../indicators/languages-changes.js';
import { intervalOf, periodState, standardPeriods } from '../periods/periods.js';
import { buildRecords } from '../records/records-build.js';
import { spDay } from '../periods/time.js';

export interface BuildInput {
  /** Normalized events; validated here. */
  events: readonly unknown[];
  /** Source ids authorized for DISCLOSURE. Events from any other source never reach a public figure. */
  disclosed: ReadonlySet<string>;
  /** Coverage of the disclosed sources only, by source kind. */
  coverage: readonly Coverage[];
  generatedAt: string;
  methodologyVersion: string;
  sync: PublicDataset['sync'];
  languages: PublicDataset['languages'];
  periods?: Period[];
  synthetic?: boolean;
  /** True only for local-only aggregations: never publishable remotely. */
  localOnly?: boolean;
  /** Emits all months since `firstDay` (for local-only view); public datasets retain 25 months. */
  allMonths?: boolean;
  /** Emits all covered days since `firstDay` when daily granularity is enabled locally. */
  allDays?: boolean;
  /** Where the figures come from; defaults to synthetic/private-aggregates by the `synthetic` flag. */
  dataScope?: PublicDataset['dataScope'];
  /** Optional explicit provenance scope (e.g. `account-activity`). */
  activityScope?: PublicDataset['activityScope'];
  /** Authorized granularities; daily cells are published only when `day` is `available`. */
  granularity?: PublicDataset['granularity'];
  /** Optional strict aggregation options (e.g. cf2 filter version/revision, excluded merge SHAs). */
  aggregateOptions?: AggregateOptions;
}

function nativeIdOf(id: string): string {
  const idx = id.lastIndexOf(':');
  return idx === -1 ? id : id.slice(idx + 1);
}

/**
 * Authorization first: collection-only and filtered events are dropped, then deduplicated across
 * sources (`repo:` vs `account:`) by stable `(kind, nativeId)` keeping richer `repo:` metadata
 * (such as code-volume stats) and newer `updatedAt`.
 */
export function selectDisclosable(
  events: readonly EventLike[],
  disclosed: ReadonlySet<string>,
  eventFilter?: (e: EventLike) => boolean,
): EventLike[] {
  const byIdentity = new Map<string, EventLike>();
  for (const e of events) {
    if (!disclosed.has(e.sourceId)) continue;
    if (e.sourceClass === 'unknown' || e.sourceClass === 'third-party') continue;
    if (eventFilter && !eventFilter(e)) continue;
    const key = `${e.kind}:${nativeIdOf(e.id)}`;
    const prev = byIdentity.get(key);
    if (!prev) {
      byIdentity.set(key, e);
      continue;
    }
    const prevRepo = prev.sourceId.startsWith('repo:');
    const nextRepo = e.sourceId.startsWith('repo:');
    if ((nextRepo && !prevRepo) || (nextRepo === prevRepo && e.updatedAt > prev.updatedAt)) {
      byIdentity.set(key, e);
    }
  }
  return [...byIdentity.values()];
}

export interface Built {
  dataset: PublicDataset;
  state: DayState;
  ctx: Ctx;
}

/** Builds the candidate dataset (not yet approved: it must go through the privacy gate). */
export function buildFrom(input: BuildInput, state: DayState): Built {
  const today = spDay(input.generatedAt);
  const ctx = makeCtx(state, input.coverage, today);
  const from =
    input.coverage
      .filter((c) => c.from)
      .map((c) => c.from!)
      .sort()[0] ?? null;
  const granularity = input.granularity ?? {
    day: 'unavailable',
    month: 'available',
    year: 'available',
  };
  const periods =
    input.periods ??
    standardPeriods(
      today,
      from,
      granularity.day === 'available',
      input.allMonths !== false,
      input.allDays === true,
    );
  const years = [
    ...new Set(
      periods.filter((p) => p.granularity === 'year').map((p) => (p as { year: number }).year),
    ),
  ];
  const dataset: PublicDataset = {
    schemaVersion: SCHEMA_VERSION,
    generatedAt: input.generatedAt,
    methodologyVersion: input.methodologyVersion,
    synthetic: input.synthetic ?? false,
    ...(input.localOnly ? { localOnly: true as const } : {}),
    dataScope: input.dataScope ?? (input.synthetic ? 'synthetic' : 'private-aggregates'),
    ...(input.activityScope ? { activityScope: input.activityScope } : {}),
    granularity,
    displayTimezone: 'America/Sao_Paulo',
    sync: input.sync,
    coverage: input.coverage.map((c) => ({
      source: c.source,
      status: c.status,
      from: c.from,
      to: c.to,
      limits: [...(c.limits ?? [])],
    })),
    periods: periods.map((period) => {
      const st = periodState(period, today);
      const { start, end } = intervalOf(period, today);
      const open = st === 'partial';
      const agg = st === 'future' ? null : sumRange(ctx, start, end);
      const metrics = Object.fromEntries(
        METRIC_IDS.map((id: MetricId) => [
          id,
          agg === null
            ? { status: 'future' as const, value: null }
            : metricValue(id, ctx, start, end, open, agg),
        ]),
      );
      const prsVal = metrics['prsCreated'];
      const hasPrsCohort =
        agg !== null &&
        prsVal !== undefined &&
        prsVal.status !== 'unavailable' &&
        prsVal.value !== null;
      return {
        period,
        state: st,
        metrics,
        ...(hasPrsCohort && { cohortMerged: agg.b.cohortMerged }),
      };
    }),
    records: buildRecords(ctx, [
      { kind: 'history' },
      ...years.map((year) => ({ kind: 'year' as const, year })),
    ]),
    languages: [
      ...input.languages.filter((l) => l.basis !== 'observed-changes'),
      ...changeLanguages(state),
    ],
  };
  return { dataset: assertValid(dataset), state, ctx };
}

/** Full (reference) build. Incremental callers pass their own state to `buildFrom`. */
export function buildDataset(input: BuildInput): Built {
  const events = selectDisclosable(parseEvents([...input.events]), input.disclosed);
  return buildFrom(input, fullAggregate(events, input.aggregateOptions));
}

function assertValid(d: PublicDataset): PublicDataset {
  const parsed = PublicDatasetSchema.safeParse(d);
  // Codes only: never echo candidate values.
  if (!parsed.success) {
    const codes = [
      ...new Set(parsed.error.issues.map((i) => (i.code === 'custom' ? i.message : i.code))),
    ];
    throw new Error(`candidate dataset invalid: ${codes.join(',')}`);
  }
  return parsed.data;
}
