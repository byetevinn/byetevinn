import { createHash } from 'node:crypto';
import type { Delta, StateFs } from '@byetevinn/storage';
import type { Collector, Gap, PipelineSource } from '../collectors/types.js';
import type { SourceClassPolicy } from '../collectors/github/account-classify.js';
import {
  buildRecoveryCheckpoint,
  campaignAuxFile,
  enqueueGapForRetry,
  extractRetryHintMs,
  nextEligiblePendingIndex,
  parseCampaign,
  promoteRetryableGaps,
  type PendingRecoveryWindow,
  type RecoveryCampaign,
} from './recovery-queue.js';
import { carryOver, errorCode, knownOf, type RunCtx } from './runner.js';

export type { RecoveryCampaign } from './recovery-queue.js';

const DAY_MS = 86_400_000;
const BANDS_DAYS = [7, 30, 90, 365] as const;
const DEFAULT_HISTORY_FLOOR = '2021-01-01T00:00:00Z';
const iso = (ms: number): string => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
const safeKey = (s: string): string => s.replace(/[^a-zA-Z0-9_-]/g, '_');

export function computePolicyHash(policy?: SourceClassPolicy): string {
  const norm = {
    allowOwnPersonal: Boolean(policy?.allowOwnPersonal),
    allowAuthorizedOrgs: Boolean(policy?.allowAuthorizedOrgs),
    allowedOrgRefs: [...(policy?.allowedOrgRefs ?? [])].sort(),
    allowThirdPartyPublic: Boolean(policy?.allowThirdPartyPublic),
  };
  return createHash('sha256').update(JSON.stringify(norm)).digest('hex').slice(0, 16);
}

/**
 * Computes contiguous recovery band `[from, to]` for `bandIndex` relative to an immutable `anchorMs`.
 * Bands: 0=[anchor-7d..anchor], 1=[anchor-30d..anchor-7d], 2=[anchor-90d..anchor-30d],
 * 3=[anchor-365d..anchor-90d], 4+=[yearly slices down to floorIso].
 */
export function bandWindowAt(
  anchorMs: number,
  bandIndex: number,
  floorIso: string,
): { from: string; to: string } | null {
  if (bandIndex === 0) return { from: iso(anchorMs - BANDS_DAYS[0] * DAY_MS), to: iso(anchorMs) };
  if (bandIndex < BANDS_DAYS.length) {
    const toMs = anchorMs - BANDS_DAYS[bandIndex - 1]! * DAY_MS;
    const fromMs = anchorMs - BANDS_DAYS[bandIndex]! * DAY_MS;
    return { from: iso(fromMs), to: iso(toMs) };
  }
  const extraYears = bandIndex - BANDS_DAYS.length;
  const toMs = anchorMs - (365 + extraYears * 365) * DAY_MS;
  const floorMs = Date.parse(floorIso);
  if (toMs <= floorMs) return null;
  const fromMs = Math.max(floorMs, toMs - 365 * DAY_MS);
  return fromMs < toMs ? { from: iso(fromMs), to: iso(toMs) } : null;
}

/** Legacy helper preserved for tests/callers: computes next contiguous window from `prevFromIso`. */
export function nextRecoveryWindow(
  anchorMs: number,
  prevFromIso: string | null,
  minOccurredIso: string | null,
): { from: string; to: string } | null {
  if (!prevFromIso) return bandWindowAt(anchorMs, 0, minOccurredIso ?? DEFAULT_HISTORY_FLOOR);
  const floor = minOccurredIso ?? DEFAULT_HISTORY_FLOOR;
  for (let i = 0; i < 20; i++) {
    const w = bandWindowAt(anchorMs, i, floor);
    if (!w) return null;
    if (w.from === prevFromIso) return bandWindowAt(anchorMs, i + 1, floor);
  }
  return null;
}

async function commitCampaignStep(
  ctx: RunCtx,
  collectorName: string,
  sourceId: string,
  key: string,
  camp: RecoveryCampaign,
  nowIso: string,
  prevOk: string | null,
  events: Parameters<typeof carryOver>[1] = [],
): Promise<Delta[]> {
  const cp = buildRecoveryCheckpoint(
    `${collectorName}:recover`,
    sourceId,
    nowIso,
    ctx.methodologyVersion,
    camp,
    prevOk,
  );
  const r = await ctx.store.commit({
    events: events.length > 0 ? await carryOver(ctx.store, events) : [],
    checkpoints: [cp],
    auxFiles: [campaignAuxFile(key, camp)],
  });
  return r.delta;
}

/**
 * Resumable, budget-balanced recovery for `account:*` sources using immutable UTC campaign
 * anchors, atomic `(events, checkpoint, recovery-queue)` commits, adaptive gap bisection, and
 * non-blocking bounded backoff without Search tombstones.
 */
export async function recoverAccountSources(
  fs: StateFs,
  ctx: RunCtx,
  collectors: readonly Collector[],
  eligible: readonly PipelineSource[],
  policy?: SourceClassPolicy,
  maxStepsPerCollector = 3,
  reserveBudget = 20,
  historyFloorOverride?: string,
): Promise<{ deltas: Delta[]; gaps: Gap[]; ran: boolean }> {
  const accountSources = eligible.filter((s) => s.id.startsWith('account:'));
  if (accountSources.length === 0 || ctx.budget.remaining() <= reserveBudget) {
    return { deltas: [], gaps: [], ran: false };
  }
  const nowMs = ctx.now();
  const nowIso = iso(nowMs);
  const pHash = computePolicyHash(policy);
  const allEvents = await ctx.store.loadEvents({});
  const deltas: Delta[] = [];
  const reportedGaps: Gap[] = [];
  let ran = false;

  for (const s of accountSources) {
    const accEvents = allEvents.filter((e) => e['sourceId'] === s.id);
    const minEvt =
      accEvents.length > 0
        ? accEvents.reduce(
            (m, e) => (e.occurredAt < m ? e.occurredAt : m),
            accEvents[0]!.occurredAt,
          )
        : null;
    const floorIso =
      historyFloorOverride ??
      (minEvt && minEvt < DEFAULT_HISTORY_FLOOR ? minEvt : DEFAULT_HISTORY_FLOOR);
    const tasks: Array<{
      c: Collector;
      camp: RecoveryCampaign;
      key: string;
      prevOk: string | null;
    }> = [];
    for (const c of collectors) {
      if (!s.kinds.includes(c.kind) || (c.appliesTo && !c.appliesTo(s.id))) continue;
      const key = `${safeKey(c.name)}__${safeKey(s.id)}`;
      const existing = parseCampaign(await fs.read(`indexes/recovery/${key}.json`));
      const prevCp = await ctx.store.loadCheckpoint(`${c.name}:recover`, s.id);
      if (
        existing?.policyHash === pHash &&
        existing.exhausted &&
        existing.openGaps.length === 0 &&
        (existing.pendingWindows?.length ?? 0) === 0
      ) {
        continue;
      }
      const camp: RecoveryCampaign =
        existing?.policyHash === pHash
          ? existing
          : {
              version: 2,
              anchorIso: nowIso,
              bandIndex: 0,
              cursor: null,
              policyHash: pHash,
              completedFrom: null,
              completedTo: null,
              openGaps: [],
              pendingWindows: [],
              exhausted: false,
            };
      promoteRetryableGaps(camp, nowMs);
      tasks.push({ c, camp, key, prevOk: prevCp?.lastSuccessAt ?? null });
    }

    for (let round = 0; round < maxStepsPerCollector; round++) {
      let progressed = false;
      for (const t of tasks) {
        if (ctx.budget.remaining() <= reserveBudget) continue;
        const stepNowMs = ctx.now();
        const stepNowIso = iso(stepNowMs);
        const pending = (t.camp.pendingWindows ??= []);
        const pendingIdx = nextEligiblePendingIndex(pending, stepNowMs);
        const pendingItem: PendingRecoveryWindow | undefined =
          pendingIdx !== -1 ? pending[pendingIdx] : undefined;
        if (!pendingItem && t.camp.exhausted) continue;

        const anchorMs = Date.parse(t.camp.anchorIso);
        const win = pendingItem
          ? { from: pendingItem.from, to: pendingItem.to }
          : bandWindowAt(anchorMs, t.camp.bandIndex, floorIso);
        const commit = (evs: Parameters<typeof carryOver>[1] = []) =>
          commitCampaignStep(ctx, t.c.name, s.id, t.key, t.camp, stepNowIso, t.prevOk, evs);

        if (!win) {
          t.camp.exhausted = true;
          deltas.push(...(await commit()));
          continue;
        }
        ran = true;
        progressed = true;
        const activeCursor = pendingItem ? pendingItem.cursor : t.camp.cursor;
        let res;
        try {
          res = await t.c.collect({
            sourceId: s.id,
            window: win,
            cursor: activeCursor,
            budget: ctx.budget,
            signal: ctx.signal,
            known: knownOf(ctx.store),
          });
        } catch (e) {
          const gap: Gap = { from: win.from, to: win.to, reason: errorCode(e) };
          const hintMs = extractRetryHintMs(e, stepNowMs);
          if (pendingItem) pending.splice(pendingIdx, 1);
          else {
            t.camp.cursor = null;
            t.camp.bandIndex += 1;
          }
          enqueueGapForRetry(t.camp, gap, {
            attempts: pendingItem?.attempts ?? 0,
            cursor: activeCursor,
            nowMs: stepNowMs,
            ...(hintMs !== undefined && { hintMs }),
          });
          reportedGaps.push(gap);
          deltas.push(...(await commit()));
          continue;
        }
        const noProgress =
          !res.pausedByBudget && res.cursor !== null && res.cursor === activeCursor;
        if (noProgress) {
          const gap: Gap = { from: win.from, to: win.to, reason: 'no-progress' };
          if (pendingItem) pending.splice(pendingIdx, 1);
          else {
            t.camp.cursor = null;
            t.camp.bandIndex += 1;
          }
          enqueueGapForRetry(t.camp, gap, {
            attempts: pendingItem?.attempts ?? 0,
            nowMs: stepNowMs,
          });
          reportedGaps.push(gap);
        } else if (res.gaps.length > 0) {
          if (pendingItem) {
            if (res.cursor === null && !res.pausedByBudget) pending.splice(pendingIdx, 1);
            else pendingItem.cursor = res.cursor;
          } else {
            if (res.cursor === null && !res.pausedByBudget) t.camp.bandIndex += 1;
            t.camp.cursor = res.cursor;
          }
          for (const g of res.gaps) {
            enqueueGapForRetry(t.camp, g, {
              attempts: pendingItem?.attempts ?? 0,
              nowMs: stepNowMs,
            });
            reportedGaps.push(g);
          }
        } else if (res.pausedByBudget || res.cursor !== null) {
          if (pendingItem) pendingItem.cursor = res.cursor;
          else t.camp.cursor = res.cursor;
        } else if (pendingItem) {
          pending.splice(pendingIdx, 1);
          if (
            pending.length === 0 &&
            t.camp.openGaps.length === 0 &&
            t.camp.completedTo !== null &&
            pendingItem.to > t.camp.completedTo &&
            pendingItem.from <= t.camp.completedTo
          ) {
            t.camp.completedTo = pendingItem.to;
          }
        } else {
          if (t.camp.completedTo === null) t.camp.completedTo = win.to;
          t.camp.completedFrom = win.from;
          t.camp.cursor = null;
          t.camp.bandIndex += 1;
          if (!bandWindowAt(anchorMs, t.camp.bandIndex, floorIso)) t.camp.exhausted = true;
        }
        deltas.push(...(await commit(res.events)));
      }
      if (!progressed) break;
    }
  }
  return { deltas, gaps: reportedGaps, ran };
}
