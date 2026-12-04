import { describe, expect, it } from 'vitest';
import { METRIC_IDS } from '@byetevinn/contracts';
import { syntheticFixtures } from '@byetevinn/contracts/fixtures';
import { METRIC_VISUAL_CATALOG, metricSemanticColor } from '@byetevinn/design';
import {
  assertSafeSvg,
  ctxOf,
  renderAnalytics,
  renderMonthly,
  renderOverview,
} from '../../index.js';

describe('metric visual identity parity & SVG rendering', () => {
  it('covers 100% of METRIC_IDS in METRIC_VISUAL_CATALOG', () => {
    for (const id of METRIC_IDS) {
      expect(METRIC_VISUAL_CATALOG[id], `Missing visual spec for ${id}`).toBeDefined();
    }
    expect(Object.keys(METRIC_VISUAL_CATALOG).sort()).toEqual([...METRIC_IDS].sort());
  });

  it('renders semantic icons and colors safely in overview, monthly and analytics SVGs', () => {
    const d = syntheticFixtures()['full']!;
    for (const theme of ['light', 'dark'] as const) {
      const c = ctxOf(theme);
      for (const lang of ['en', 'pt-BR'] as const) {
        const ov = renderOverview(d, lang, c);
        const mo = renderMonthly(d, lang, c);
        const an = renderAnalytics(d, lang, c);
        assertSafeSvg(ov);
        assertSafeSvg(mo);
        assertSafeSvg(an);
        expect(ov).toContain('<g transform=');
        expect(an).toContain('<g transform=');
        expect(mo).toContain(metricSemanticColor('prsCreated', theme));
        expect(mo).toContain(metricSemanticColor('prsMergedAuthored', theme));
      }
    }
  });
});
