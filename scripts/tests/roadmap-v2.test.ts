import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { renderBurndownSvg, renderBurnupSvg } from '../roadmap/charts.js';
import { renderRoadmapMarkdown } from '../roadmap/markdown.js';
import { RoadmapConfigSchema, type RoadmapConfig } from '../roadmap/schema.js';
import { applyIssueSync, parseCompactPages, type CompactIssueRow } from '../roadmap/sync.js';
import { detectDependencyCycle, validateRoadmapConfig } from '../roadmap/validate.js';

const CONFIG_PATH = resolve(import.meta.dirname, '../../docs/governance/roadmap-config.json');

function loadRepoConfig(): RoadmapConfig {
  return RoadmapConfigSchema.parse(JSON.parse(readFileSync(CONFIG_PATH, 'utf8')));
}

describe('roadmap v2 governance', () => {
  it('validates current roadmap and reconciles weighted totals with its latest snapshot', () => {
    const raw = JSON.parse(readFileSync(CONFIG_PATH, 'utf8'));
    const { summary, errors } = validateRoadmapConfig(raw);
    expect(errors).toEqual([]);
    const cfg = loadRepoConfig();
    const latest = cfg.snapshots.at(-1)!;
    expect(summary.totalDeliveries).toBe(latest.totalDeliveries);
    expect(summary.doneDeliveries).toBe(latest.doneCount);
    expect(summary.totalPoints).toBe(latest.totalPoints);
    expect(summary.donePoints).toBe(latest.donePoints);
    expect(summary.remainingPoints).toBe(latest.remainingPoints);
    expect(cfg.items.find((i) => i.number === 162)).toMatchObject({
      weight: 8,
      wave: 3,
      parent: 1,
      blockedBy: [26, 28, 134],
    });
    expect(cfg.items.find((i) => i.number === 32)?.blockedBy).toContain(162);
  });

  it('keeps DEVOPS effort separate from V1 and validates milestone mapping', () => {
    const cfg = loadRepoConfig();
    const { summary, errors } = validateRoadmapConfig(cfg);
    expect(errors).toEqual([]);
    expect(summary.totalPoints).toBe(221);
    expect(summary.totalDeliveries).toBe(37);
    expect(cfg.releases?.find((r) => r.version === 'v0.7.0')).toMatchObject({
      estimatedPoints: 29,
      issues: [253, 254, 255, 256, 257, 258, 259, 260],
    });
    expect(cfg.items.find((i) => i.number === 243)?.blockedBy).toContain(260);
    expect(renderRoadmapMarkdown(cfg, summary)).toContain('Progresso por versão');
    const invalid = structuredClone(cfg);
    invalid.releases![0]!.issues.push(99999);
    expect(validateRoadmapConfig(invalid).errors.some((e) => e.includes('#99999'))).toBe(true);
  });

  it('rejects non-Fibonacci weights and dependency cycles', () => {
    const cfg = loadRepoConfig();
    const badWeight = structuredClone(cfg);
    badWeight.items[1]!.weight = 4;
    expect(() => validateRoadmapConfig(badWeight)).toThrow();

    const cyclic = structuredClone(cfg);
    cyclic.items.find((i) => i.number === 2)!.blockedBy = [3];
    cyclic.items.find((i) => i.number === 3)!.blockedBy = [2];
    expect(detectDependencyCycle(cyclic.items)).not.toBeNull();
    expect(validateRoadmapConfig(cyclic).errors.some((e) => e.includes('Ciclo'))).toBe(true);
  });

  it('excludes #1, #64 and not_planned/duplicate issues from counted progress', () => {
    const cfg = loadRepoConfig();
    const mod = structuredClone(cfg);
    const ep16 = mod.items.find((i) => i.number === 17)!;
    ep16.state = 'closed';
    ep16.stateReason = 'not_planned';
    ep16.nativeStatus = 'Not planned';
    const { summary } = validateRoadmapConfig(mod);
    const baseline = validateRoadmapConfig(cfg).summary;
    const wasDone = cfg.items.find((i) => i.number === 17)?.stateReason === 'completed';
    expect(summary.donePoints).toBe(baseline.donePoints - (wasDone ? 5 : 0));
    expect(summary.doneDeliveries).toBe(baseline.doneDeliveries - (wasDone ? 1 : 0));
  });

  it('renders burnup/burndown SVGs with explicit 1-point baseline notice and preserves v1 48% in markdown', () => {
    const cfg = loadRepoConfig();
    const { summary } = validateRoadmapConfig(cfg);
    const burnup = renderBurnupSvg(cfg.snapshots);
    const burndown = renderBurndownSvg(cfg.snapshots);
    expect(burnup).toContain(`${summary.donePoints} / ${summary.totalPoints} SP`);
    if (cfg.snapshots.length === 1) expect(burnup).toContain('histórica insuficiente');
    expect(burndown).toContain(`${summary.remainingPoints} SP restantes`);

    const md = renderRoadmapMarkdown(cfg, summary);
    expect(md).toContain(`**${summary.percent.toFixed(2).replace('.', ',')}%**`);
    expect(md).toContain('**48,00%** (14/32)');
    expect(md).toContain('```mermaid');
  });

  it('includes #167 outside denominator and parses compact NDJSON pages cleanly', () => {
    const cfg = loadRepoConfig();
    expect(cfg.items.find((i) => i.number === 167)).toMatchObject({
      weight: null,
      includedInDenominator: false,
      parent: 1,
      type: 'Task',
      wave: 4,
      priority: 'P1',
      blockedBy: [2, 6],
    });
    const rows = parseCompactPages(
      '[{"number":1,"state":"open","state_reason":null,"labels":["a][b"]}]\n[{"number":2,"state":"closed","state_reason":"completed","labels":[]}]\n',
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]!.labels).toEqual(['a][b']);
  });

  it('fails closed on missing issue, handles reopen/duplicate, and appends intraday snapshot only on change', () => {
    const cfg = loadRepoConfig();
    const toRows = (c: RoadmapConfig): CompactIssueRow[] =>
      c.items.map((i) => ({
        number: i.number,
        state: i.state,
        state_reason: i.stateReason,
        labels: i.needsMaintainer ? ['needs:maintainer'] : [],
      }));

    const rows = toRows(cfg);
    expect(() => applyIssueSync(cfg, rows.slice(1), '2026-12-04T22:30:00Z')).toThrow(/ausente/);

    const noop = applyIssueSync(cfg, rows, '2026-12-04T22:30:00Z');
    expect(noop.changed).toBe(false);
    expect(noop.config.snapshots).toHaveLength(cfg.snapshots.length);

    // Simulate an open weighted item independently of live roadmap closure.
    const fixture = structuredClone(cfg);
    const target = fixture.items.find((i) => i.number === 162)!;
    target.state = 'open';
    target.stateReason = null;
    target.nativeStatus = 'Todo';
    const initial = validateRoadmapConfig(fixture).summary;
    Object.assign(fixture.snapshots.at(-1)!, {
      donePoints: initial.donePoints,
      remainingPoints: initial.remainingPoints,
      doneCount: initial.doneDeliveries,
    });
    const fixtureRows = toRows(fixture);
    const closedRows = fixtureRows.map((r) =>
      r.number === 162 ? { ...r, state: 'closed' as const, state_reason: 'completed' as const } : r,
    );
    const updated = applyIssueSync(fixture, closedRows, '2026-12-04T22:30:00Z');
    expect(updated.changed).toBe(true);
    expect(updated.config.snapshots).toHaveLength(cfg.snapshots.length + 1);
    expect(updated.config.snapshots.at(-1)?.observedAt).toBe('2026-12-04T22:30:00Z');
    expect(renderBurnupSvg(updated.config.snapshots)).toContain('2026-12-04 22:30Z');

    // Reopen it -> resets nativeStatus from Done to Todo
    const reopened = applyIssueSync(updated.config, fixtureRows, '2026-12-04T23:00:00Z');
    expect(reopened.config.items.find((i) => i.number === 162)?.nativeStatus).toBe('Todo');
  });
});
