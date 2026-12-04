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
  it('validates docs/governance/roadmap-config.json with 213 SP, 85 SP done (39.91%), 37 sub-issues and 87 blocked_by edges', () => {
    const raw = JSON.parse(readFileSync(CONFIG_PATH, 'utf8'));
    const { summary, errors } = validateRoadmapConfig(raw);
    expect(errors).toEqual([]);
    expect(summary.totalDeliveries).toBe(36);
    expect(summary.doneDeliveries).toBe(14);
    expect(summary.totalPoints).toBe(213);
    expect(summary.donePoints).toBe(85);
    expect(summary.remainingPoints).toBe(128);
    expect(summary.percent).toBe(39.91);
    expect(summary.subIssuesCount).toBe(37);
    expect(summary.blockedByEdgesCount).toBe(87);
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
    expect(summary.donePoints).toBe(85);
    expect(summary.doneDeliveries).toBe(14);
  });

  it('renders burnup/burndown SVGs with explicit 1-point baseline notice and preserves v1 48% in markdown', () => {
    const cfg = loadRepoConfig();
    const { summary } = validateRoadmapConfig(cfg);
    const burnup = renderBurnupSvg(cfg.snapshots);
    const burndown = renderBurndownSvg(cfg.snapshots);
    expect(burnup).toContain('85 / 213 SP');
    expect(burnup).toContain('histórica insuficiente');
    expect(burndown).toContain('128 SP restantes');

    const md = renderRoadmapMarkdown(cfg, summary);
    expect(md).toContain('**39,91%**');
    expect(md).toContain('**48,00%** (14/32)');
    expect(md).toContain('```mermaid');
  });
});
