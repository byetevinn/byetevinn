import { createHash } from 'node:crypto';
import type { Checkpoint, Delta, StateFs } from '@byetevinn/storage';
import type { Collector, Gap, PipelineSource } from '../collectors/types.js';
import type { SourceClassPolicy } from '../collectors/github/account-classify.js';
import { carryOver, errorCode, knownOf, type RunCtx } from './runner.js';

const DAY_MS = 86_400_000;
const BANDS_DAYS = [7, 30, 90, 365] as const;
const DEFAULT_HISTORY_FLOOR = '2021-01-01T00:00:00Z';
const iso = (ms: number): string => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
const safeKey = (s: string): string => s.replace(/[^a-zA-Z0-9_-]/g, '_');

export interface RecoveryCampaign {
  version: 2;
  anchorIso: string;
  bandIndex: number;
  cursor: string | null;
  policyHash: string;
  completedFrom: string | null;
  completedTo: string | null;
  openGaps: Gap[];
  exhausted: boolean;
}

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

async function readCampaign(fs: StateFs, key: string): Promise<RecoveryCampaign | null> {
  const raw = await fs.read(`indexes/recovery/${key}.json`);
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as Partial<RecoveryCampaign>;
    return p.version === 2 && typeof p.anchorIso === 'string' ? (p as RecoveryCampaign) : null;
  } catch {
    return null;
  }
}

async function writeCampaign(fs: StateFs, key: string, c: RecoveryCampaign): Promise<void> {
  await fs.writeAtomic(`indexes/recovery/${key}.json`, JSON.stringify(c));
}

function buildCheckpoint(
  collector: string,
  sourceId: string,
  nowIso: string,
  methodologyVersion: string,
  camp: RecoveryCampaign,
  prevLastSuccess: string | null,
): Checkpoint {
  const cleanComplete = camp.exhausted && camp.openGaps.length === 0;
  const hasSpan = camp.completedFrom !== null && camp.completedTo !== null;
  return {
    collector,
    sourceId,
    state: cleanComplete ? 'complete' : 'running',
    lastRunAt: nowIso,
    lastSuccessAt: cleanComplete ? nowIso : prevLastSuccess,
    cursor: camp.cursor,
    window: hasSpan ? { from: camp.completedFrom!, to: camp.completedTo! } : null,
    coveredThrough: hasSpan ? camp.completedTo! : null,
    gaps: camp.openGaps,
    schemaVersion: 1,
    methodologyVersion,
  };
}

/**
 * Resumable, budget-balanced reclassification for `account:*` sources using immutable UTC campaign
 * anchors, per-(collector, source, policy) checkpoints, explicit gap preservation, and no Search tombstones.
 */
export async function recoverAccountSources(
  fs: StateFs,
  ctx: RunCtx,
  collectors: readonly Collector[],
  eligible: readonly PipelineSource[],
  policy?: SourceClassPolicy,
  maxStepsPerCollector = 3,
  reserveBudget = 20,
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
    const floorIso = minEvt && minEvt < DEFAULT_HISTORY_FLOOR ? minEvt : DEFAULT_HISTORY_FLOOR;

    // Build active per-collector campaigns and step round-robin so no collector starves
    const tasks: Array<{
      c: Collector;
      camp: RecoveryCampaign;
      key: string;
      prevOk: string | null;
    }> = [];
    for (const c of collectors) {
      if (!s.kinds.includes(c.kind) || (c.appliesTo && !c.appliesTo(s.id))) continue;
      const key = `${safeKey(c.name)}__${safeKey(s.id)}`;
      const existing = await readCampaign(fs, key);
      const prevCp = await ctx.store.loadCheckpoint(`${c.name}:recover`, s.id);
      if (
        existing &&
        existing.policyHash === pHash &&
        existing.exhausted &&
        existing.openGaps.length === 0
      ) {
        continue;
      }
      const camp: RecoveryCampaign =
        existing && existing.policyHash === pHash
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
              exhausted: false,
            };
      tasks.push({ c, camp, key, prevOk: prevCp?.lastSuccessAt ?? null });
    }

    for (let round = 0; round < maxStepsPerCollector; round++) {
      let progressed = false;
      for (const t of tasks) {
        if (t.camp.exhausted || ctx.budget.remaining() <= reserveBudget) continue;
        const anchorMs = Date.parse(t.camp.anchorIso);
        const win = bandWindowAt(anchorMs, t.camp.bandIndex, floorIso);
        if (!win) {
          t.camp.exhausted = true;
          await writeCampaign(fs, t.key, t.camp);
          await ctx.store.commit({
            events: [],
            checkpoints: [
              buildCheckpoint(
                `${t.c.name}:recover`,
                s.id,
                nowIso,
                ctx.methodologyVersion,
                t.camp,
                t.prevOk,
              ),
            ],
          });
          continue;
        }
        ran = true;
        progressed = true;
        let res;
        try {
          res = await t.c.collect({
            sourceId: s.id,
            window: win,
            cursor: t.camp.cursor,
            budget: ctx.budget,
            signal: ctx.signal,
            known: knownOf(ctx.store),
          });
        } catch (e) {
          const code = errorCode(e);
          const gap: Gap = { from: win.from, to: win.to, reason: code };
          t.camp.openGaps.push(gap);
          reportedGaps.push(gap);
          await writeCampaign(fs, t.key, t.camp);
          await ctx.store.commit({
            events: [],
            checkpoints: [
              buildCheckpoint(
                `${t.c.name}:recover`,
                s.id,
                nowIso,
                ctx.methodologyVersion,
                t.camp,
                t.prevOk,
              ),
            ],
          });
          continue;
        }
        const noProgress = res.cursor !== null && res.cursor === t.camp.cursor;
        if (noProgress) {
          const gap: Gap = { from: win.from, to: win.to, reason: 'no-progress' };
          t.camp.openGaps.push(gap);
          reportedGaps.push(gap);
          t.camp.cursor = null;
          t.camp.bandIndex += 1;
        } else if (res.gaps.length > 0) {
          t.camp.openGaps.push(...res.gaps);
          reportedGaps.push(...res.gaps);
          if (res.cursor === null && !res.pausedByBudget) {
            t.camp.bandIndex += 1;
          }
          t.camp.cursor = res.cursor;
        } else if (res.pausedByBudget || res.cursor !== null) {
          t.camp.cursor = res.cursor;
        } else {
          // Contiguous gap-free completion of this band
          if (t.camp.completedTo === null) t.camp.completedTo = win.to;
          t.camp.completedFrom = win.from;
          t.camp.cursor = null;
          t.camp.bandIndex += 1;
          if (!bandWindowAt(anchorMs, t.camp.bandIndex, floorIso)) t.camp.exhausted = true;
        }
        await writeCampaign(fs, t.key, t.camp);
        const cp = buildCheckpoint(
          `${t.c.name}:recover`,
          s.id,
          nowIso,
          ctx.methodologyVersion,
          t.camp,
          t.prevOk,
        );
        const r = await ctx.store.commit({
          events: await carryOver(ctx.store, res.events),
          checkpoints: [cp],
        });
        deltas.push(...r.delta);
      }
      if (!progressed) break;
    }
  }
  return { deltas, gaps: reportedGaps, ran };
}
