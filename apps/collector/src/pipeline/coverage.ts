import type { SourceId } from '@byetevinn/contracts';
import { spDay, type Coverage } from '@byetevinn/metrics';
import type { Checkpoint } from '@byetevinn/storage';
import type { Collector, PipelineSource } from '../collectors/types.js';

interface Interval {
  from: string;
  to: string;
}

/** Merges intervals that overlap or touch (<= 1 day apart). */
function merge(xs: Interval[]): Interval[] {
  const sorted = [...xs].sort((a, b) => a.from.localeCompare(b.from));
  const out: Interval[] = [];
  for (const x of sorted) {
    const last = out[out.length - 1];
    if (last && x.from <= nextDay(last.to)) last.to = x.to > last.to ? x.to : last.to;
    else out.push({ ...x });
  }
  return out;
}

const nextDay = (d: string): string =>
  new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/**
 * Coverage per source kind, from checkpoints of the sources authorized for DISCLOSURE only.
 * A source contributes the most recent contiguous interval its completed sync/backfill windows
 * cover; the kind is `complete` only when every expected source has such an interval without
 * gaps, and the reported range is the intersection (the weakest source).
 */
export function coverageFrom(
  kinds: readonly SourceId[],
  collectors: readonly Collector[],
  sources: readonly PipelineSource[],
  disclosed: ReadonlySet<string>,
  checkpoints: readonly Checkpoint[],
): Coverage[] {
  return kinds.map((kind): Coverage => {
    const names = collectors.filter((c) => c.kind === kind).map((c) => c.name);
    const expected = sources.filter((s) => s.kinds.includes(kind) && disclosed.has(s.id));
    const per = expected.map((s) => {
      const of = (suffix: string) =>
        checkpoints.filter(
          (cp) => cp.sourceId === s.id && names.some((n) => cp.collector === n + suffix),
        );
      const mine = [...of(''), ...of(':backfill'), ...of(':recover')];
      // A complete, gap-free reconciliation is evidence: it proves its window and resolves gaps inside it.
      const proofs = of(':reconcile').filter(
        (cp) =>
          cp.state === 'complete' &&
          cp.gaps.length === 0 &&
          cp.window !== null &&
          cp.coveredThrough !== null,
      );
      const intervals = [...mine, ...proofs]
        .filter((cp) => cp.coveredThrough !== null && cp.window !== null && cp.state !== 'failed')
        .map((cp) => ({ from: spDay(cp.window!.from), to: spDay(cp.coveredThrough!) }));
      const best = merge(intervals).pop() ?? null;
      const open = mine
        .flatMap((cp) => cp.gaps.map((g) => ({ cp, g })))
        .filter(
          ({ cp, g }) =>
            !proofs.some(
              (p) =>
                p.window!.from <= g.from &&
                p.window!.to >= g.to &&
                p.lastRunAt !== null &&
                cp.lastRunAt !== null &&
                p.lastRunAt >= cp.lastRunAt &&
                p.methodologyVersion === cp.methodologyVersion,
            ),
        );
      return { best, clean: best !== null && open.length === 0 };
    });
    const found = per.filter((p) => p.best !== null);
    if (expected.length === 0 || found.length === 0)
      return { source: kind, status: 'unavailable', from: null, to: null };
    const from = found.map((p) => p.best!.from).reduce((a, b) => (a > b ? a : b));
    const to = found.map((p) => p.best!.to).reduce((a, b) => (a < b ? a : b));
    const complete = found.length === expected.length && per.every((p) => p.clean) && from <= to;
    return from > to
      ? { source: kind, status: 'unavailable', from: null, to: null }
      : { source: kind, status: complete ? 'complete' : 'partial', from, to };
  });
}

export async function verifyOfficialCoverage(
  coverage: Coverage[],
  days: ReadonlyMap<string, { official: number }>,
  verifier?: (days: ReadonlyMap<string, number>, cov: Coverage) => Promise<{ verified: boolean }>,
): Promise<{ coverage: Coverage[]; verified: boolean }> {
  if (!verifier) return { coverage, verified: false };
  const offCov = coverage.find((c) => c.source === 'official');
  if (!offCov || offCov.status !== 'complete' || !offCov.from || !offCov.to) {
    return { coverage, verified: false };
  }
  const offDays = new Map<string, number>();
  for (const [day, bucket] of days) {
    if (day >= offCov.from && day <= offCov.to) offDays.set(day, bucket.official);
  }
  const ov = await verifier(offDays, offCov);
  if (!ov.verified) return { coverage, verified: false };
  return {
    verified: true,
    coverage: coverage.map((c) => (c.source === 'official' ? { ...c, limits: [] } : c)),
  };
}

/** Computes coverage and applies scope limits + partial status for pending `account:*` provenance. */
export function buildPipelineCoverage(
  kinds: readonly SourceId[],
  collectors: readonly Collector[],
  sources: readonly PipelineSource[],
  disclosed: ReadonlySet<string>,
  checkpoints: readonly Checkpoint[],
  pendingAccountProvenance: boolean,
  coverageLimits?: Partial<
    Record<SourceId, Array<'default-branch-only' | 'official-scope-unverified'>>
  >,
): Coverage[] {
  const activity = new Set<SourceId>(['commits', 'prs', 'issues', 'reviews']);
  return coverageFrom(kinds, collectors, sources, disclosed, checkpoints).map((c) => ({
    ...c,
    ...(pendingAccountProvenance && activity.has(c.source) && c.status === 'complete'
      ? { status: 'partial' as const }
      : {}),
    limits: coverageLimits?.[c.source] ?? [],
  }));
}
