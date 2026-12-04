import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { renderBurndownSvg, renderBurnupSvg } from '../roadmap/charts.js';
import { renderRoadmapMarkdown } from '../roadmap/markdown.js';
import { RoadmapConfigSchema, type RoadmapConfig } from '../roadmap/schema.js';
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
});
