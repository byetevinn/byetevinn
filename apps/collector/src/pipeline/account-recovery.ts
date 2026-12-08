import { createHash } from 'node:crypto';
import type { Checkpoint, Delta, StateFs } from '@byetevinn/storage';
import type { Collector, PipelineSource } from '../collectors/types.js';
import type { SourceClassPolicy } from '../collectors/github/account-classify.js';
import { carryOver, errorCode, knownOf, type RunCtx } from './runner.js';

const DAY_MS = 86_400_000;
const BANDS_DAYS = [7, 30, 90, 365] as const;
const POLICY_HASH_PATH = 'indexes/account-policy.json';
const iso = (ms: number): string => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

export function computePolicyHash(policy?: SourceClassPolicy): string {
  const norm = {
    allowOwnPersonal: Boolean(policy?.allowOwnPersonal),
    allowAuthorizedOrgs: Boolean(policy?.allowAuthorizedOrgs),
    allowedOrgRefs: [...(policy?.allowedOrgRefs ?? [])].sort(),
    allowThirdPartyPublic: Boolean(policy?.allowThirdPartyPublic),
  };
  return createHash('sha256').update(JSON.stringify(norm)).digest('hex').slice(0, 16);
}

/** Returns the ordered recovery window `[from, to]` after `prevFrom` (7d -> 30d -> 90d -> 365d -> historical). */
export function nextRecoveryWindow(
  nowMs: number,
  prevFromIso: string | null,
  minOccurredIso: string | null,
): { from: string; to: string } | null {
  if (!prevFromIso) return { from: iso(nowMs - BANDS_DAYS[0] * DAY_MS), to: iso(nowMs) };
  const prevFromMs = Date.parse(prevFromIso);
  for (let i = 0; i < BANDS_DAYS.length - 1; i++) {
    const curBoundary = nowMs - BANDS_DAYS[i]! * DAY_MS;
    if (prevFromMs >= curBoundary - 1000) {
      return { from: iso(nowMs - BANDS_DAYS[i + 1]! * DAY_MS), to: prevFromIso };
    }
  }
  if (!minOccurredIso || prevFromIso <= minOccurredIso) return null;
  const nextFromMs = Math.max(Date.parse(minOccurredIso), prevFromMs - 365 * DAY_MS);
  if (nextFromMs >= prevFromMs) return null;
  return { from: iso(nextFromMs), to: prevFromIso };
}

async function policyChanged(fs: StateFs, policyHash: string): Promise<boolean> {
  const raw = await fs.read(POLICY_HASH_PATH);
  if (!raw) return true;
  try {
    return (JSON.parse(raw) as { hash?: string }).hash !== policyHash;
  } catch {
    return true;
  }
}

/**
 * Resumable, budget-bounded reclassification for `account:*` sources (7d/30d -> 90d/365d -> history).
 * Never tombstones events and persists checkpoints so runs resume without repeating 30d loops.
 */
export async function recoverAccountSources(
  fs: StateFs,
  ctx: RunCtx,
  collectors: readonly Collector[],
  eligible: readonly PipelineSource[],
  policy?: SourceClassPolicy,
  maxStepsPerCollector = 4,
): Promise<{ deltas: Delta[]; ran: boolean }> {
  const accountSources = eligible.filter((s) => s.id.startsWith('account:'));
  if (accountSources.length === 0 || ctx.budget.remaining() <= 0) {
    return { deltas: [], ran: false };
  }
  const nowMs = ctx.now();
  const nowIso = iso(nowMs);
  const pHash = computePolicyHash(policy);
  const invalidated = await policyChanged(fs, pHash);
  const allEvents = await ctx.store.loadEvents({});
  const deltas: Delta[] = [];
  let ran = false;

  for (const s of accountSources) {
    const accEvents = allEvents.filter((e) => e['sourceId'] === s.id);
    const minOccurredIso =
      accEvents.length > 0
        ? accEvents.reduce(
            (m, e) => (e.occurredAt < m ? e.occurredAt : m),
            accEvents[0]!.occurredAt,
          )
        : null;

    for (const c of collectors) {
      if (!s.kinds.includes(c.kind) || (c.appliesTo && !c.appliesTo(s.id))) continue;
      if (ctx.budget.remaining() <= 0) break;

      const cpName = `${c.name}:recover`;
      const prev = await ctx.store.loadCheckpoint(cpName, s.id);
      const hasLegacy = accEvents.some(
        (e) =>
          c.kinds.includes(e['kind'] as never) &&
          (e['sourceClass'] === undefined ||
            (e['sourceClass'] === 'org-authorized' && !e['sourceRef'])),
      );
      if (!invalidated && prev?.state === 'complete' && !hasLegacy) continue;

      let window =
        !invalidated && prev?.state === 'running' && prev.window
          ? prev.window
          : nextRecoveryWindow(nowMs, null, minOccurredIso);
      let cursor = !invalidated && prev?.state === 'running' ? prev.cursor : null;
      let steps = 0;

      while (window && steps < maxStepsPerCollector && ctx.budget.remaining() > 0) {
        ran = true;
        steps++;
        let res;
        try {
          res = await c.collect({
            sourceId: s.id,
            window,
            cursor,
            budget: ctx.budget,
            signal: ctx.signal,
            known: knownOf(ctx.store),
          });
        } catch (e) {
          const code = errorCode(e);
          const cp: Checkpoint = {
            collector: cpName,
            sourceId: s.id,
            state: code === 'budget-exhausted' ? 'running' : 'failed',
            lastRunAt: nowIso,
            lastSuccessAt: prev?.lastSuccessAt ?? null,
            cursor,
            window,
            coveredThrough: prev?.coveredThrough ?? null,
            gaps: [{ from: window.from, to: window.to, reason: code }],
            schemaVersion: 1,
            methodologyVersion: ctx.methodologyVersion,
          };
          await ctx.store.commit({ events: [], checkpoints: [cp] });
          break;
        }
        let nextWin: { from: string; to: string } | null = window;
        const nextCursor = res.cursor;
        let state: Checkpoint['state'] = 'running';
        if (nextCursor === null) {
          nextWin = nextRecoveryWindow(nowMs, window.from, minOccurredIso);
          if (!nextWin) {
            state = 'complete';
            nextWin = window;
          }
        }
        const cp: Checkpoint = {
          collector: cpName,
          sourceId: s.id,
          state,
          lastRunAt: nowIso,
          lastSuccessAt: state === 'complete' ? nowIso : (prev?.lastSuccessAt ?? null),
          cursor: nextCursor,
          window: nextWin,
          coveredThrough: state === 'complete' ? nowIso : (prev?.coveredThrough ?? null),
          gaps: [],
          schemaVersion: 1,
          methodologyVersion: ctx.methodologyVersion,
        };
        const r = await ctx.store.commit({
          events: await carryOver(ctx.store, res.events),
          checkpoints: [cp],
        });
        deltas.push(...r.delta);
        if (state === 'complete') break;
        window = nextWin;
        cursor = nextCursor;
      }
    }
  }
  await fs.writeAtomic(POLICY_HASH_PATH, JSON.stringify({ hash: pHash, updatedAt: nowIso }));
  return { deltas, ran };
}
