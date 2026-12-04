import { execFileSync } from 'node:child_process';
import type { RoadmapConfig } from './schema.js';
import { computeRoadmapSummary } from './validate.js';

export interface CompactIssueRow {
  number: number;
  state: 'open' | 'closed';
  state_reason: 'completed' | 'not_planned' | 'duplicate' | 'reopened' | null;
  labels: string[];
}

/** Parses NDJSON pages emitted by `gh api --paginate --jq` without fragile regex bracket replacement. */
export function parseCompactPages(ndjson: string): CompactIssueRow[] {
  const rows: CompactIssueRow[] = [];
  for (const line of ndjson.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const parsed = JSON.parse(trimmed) as CompactIssueRow[];
    if (!Array.isArray(parsed)) throw new Error('Página de issues inválida (esperado array)');
    rows.push(...parsed);
  }
  return rows;
}

export function fetchCompactIssues(repository: string): CompactIssueRow[] {
  const out = execFileSync(
    'gh',
    [
      'api',
      '--paginate',
      '-H',
      'X-GitHub-Api-Version: 2026-03-10',
      '--jq',
      '[.[] | select(.pull_request | not) | {number, state, state_reason: (.state_reason // null), labels: [.labels[].name]}]',
      `/repos/${repository}/issues?state=all&per_page=100`,
    ],
    { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 },
  );
  return parseCompactPages(out);
}

/**
 * Reconciles config items against fetched GitHub issues, failing closed if any configured issue
 * is missing, and appends an intraday snapshot only when weighted totals/counts actually change.
 */
export function applyIssueSync(
  input: RoadmapConfig,
  rows: readonly CompactIssueRow[],
  nowIso: string,
): { config: RoadmapConfig; changed: boolean } {
  const config = structuredClone(input);
  const byNum = new Map(rows.map((r) => [r.number, r]));
  let itemChanged = false;

  for (const item of config.items) {
    const live = byNum.get(item.number);
    if (!live) {
      throw new Error(`Issue configurada #${item.number} ausente na resposta da API`);
    }
    const nextMaintainer = live.labels.includes('needs:maintainer');
    const nextReason = live.state_reason ?? null;
    let nextNative = item.nativeStatus;
    if (live.state === 'closed') {
      nextNative =
        nextReason === 'not_planned'
          ? 'Not planned'
          : nextReason === 'duplicate'
            ? 'Duplicate'
            : 'Done';
    } else if (
      item.nativeStatus === 'Done' ||
      item.nativeStatus === 'Not planned' ||
      item.nativeStatus === 'Duplicate'
    ) {
      nextNative = 'Todo';
    }
    if (
      item.state !== live.state ||
      item.stateReason !== nextReason ||
      item.needsMaintainer !== nextMaintainer ||
      item.nativeStatus !== nextNative
    ) {
      item.state = live.state;
      item.stateReason = nextReason;
      item.needsMaintainer = nextMaintainer;
      item.nativeStatus = nextNative;
      itemChanged = true;
    }
  }

  const summary = computeRoadmapSummary(config);
  const latest = config.snapshots[config.snapshots.length - 1]!;
  const metricsChanged =
    latest.totalPoints !== summary.totalPoints ||
    latest.donePoints !== summary.donePoints ||
    latest.doneCount !== summary.doneDeliveries;

  if (metricsChanged) {
    const date = nowIso.slice(0, 10);
    config.snapshots.push({
      date,
      observedAt: nowIso.replace(/\.\d{3}Z$/, 'Z'),
      totalPoints: summary.totalPoints,
      donePoints: summary.donePoints,
      remainingPoints: summary.remainingPoints,
      doneCount: summary.doneDeliveries,
      totalDeliveries: summary.totalDeliveries,
      note: `Marco automático reconciliado: ${summary.donePoints}/${summary.totalPoints} SP (${summary.doneDeliveries}/${summary.totalDeliveries} entregas).`,
    });
  }

  return { config, changed: itemChanged || metricsChanged };
}
