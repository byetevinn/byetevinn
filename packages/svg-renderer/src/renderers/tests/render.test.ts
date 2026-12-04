import { describe, expect, it } from 'vitest';
import { syntheticFixtures } from '@byetevinn/contracts/fixtures';
import { findSensitiveStrings } from '@byetevinn/privacy';
import { isWellFormed, renderAll, renderSelective } from '../../index.js';

const fx = syntheticFixtures();
const render = (name: string) => renderAll(fx[name], { preview: true });
const get = (rs: ReturnType<typeof render>, name: string, lang = 'en', theme = 'dark') =>
  rs.find((r) => r.path === `generated/svg/${name}.${lang}.${theme}.svg`)!.svg;
/** Copies the first month's metrics into an open history period (history is always in progress, so statuses are partial). */
function withHistory(name: string) {
  const d = structuredClone(fx[name]!);
  const metrics = Object.fromEntries(
    Object.entries(d.periods[0]!.metrics)
      .filter((entry): entry is [string, NonNullable<(typeof entry)[1]>] => entry[1] !== undefined)
      .map(([k, v]) => [
        k,
        v.status === 'observed' ? { status: 'partial' as const, value: v.value } : v,
      ]),
  );
  d.periods.push({
    period: { granularity: 'history', from: '2025-01-01' },
    state: 'partial',
    metrics,
  } as never);
  return renderAll(d, { preview: true });
}
const text = (svg: string) => svg.replace(/<[^>]+>/g, ' ');

describe('renderAll', () => {
  const all = render('full');
  it('produces 4 views x 2 languages x 2 themes plus static and animated banners, with stable paths', () => {
    expect(all).toHaveLength(24);
    expect(new Set(all.map((r) => r.path)).size).toBe(24);
    expect(
      all.every((r) => /^generated\/svg\/[a-z-]+\.(en|pt-BR)\.(light|dark)\.svg$/.test(r.path)),
    ).toBe(true);
  });
  it('is deterministic and every file is well-formed, inert and accessible', () => {
    expect(renderAll(fx['full'], { preview: true })).toEqual(all);
    for (const r of all) {
      expect(isWellFormed(r.svg), r.path).toBe(true);
      expect(r.svg, r.path).toMatch(/role="img"/);
      expect(r.svg, r.path).toMatch(/<title id=".*?">.+<\/title><desc id=".*?">.+<\/desc>/);
      expect(r.svg, r.path).toMatch(/viewBox="0 0 \d+ \d+"/);
      expect(r.svg, r.path).not.toMatch(/<script|\son\w+=|<foreignObject|href="http/i);
      expect(findSensitiveStrings(text(r.svg)), r.path).toEqual([]);
    }
  });
  it('translates and themes: languages and themes differ, tokens come from the design system', () => {
    expect(get(all, 'overview', 'en')).toContain('Last 30 days');
    expect(get(all, 'overview', 'pt-BR')).toContain('Últimos 30 dias');
    expect(get(all, 'overview', 'en', 'dark')).toContain('#0d1117');
    expect(get(all, 'overview', 'en', 'light')).toContain('#ffffff');
    expect(get(all, 'monthly', 'en')).not.toBe(get(all, 'monthly', 'pt-BR'));
  });
  it('identifies synthetic data as preview in every data view', () => {
    for (const v of ['overview', 'monthly', 'analytics', 'status'])
      expect(get(all, v, 'en')).toContain('PREVIEW');
    expect(get(all, 'overview', 'pt-BR')).toContain('PRÉVIA');
    expect(get(all, 'status', 'pt-BR')).toContain('PRÉVIA');
  });
  it('refuses synthetic data when not in preview mode', () => {
    expect(() => renderAll(fx['full'], { preview: false })).toThrow(/NOT_PREVIEW/);
  });
});

describe('data states are never shown as zero', () => {
  it('unavailable cells show a marker and the status, not 0', () => {
    const o = get(render('full'), 'overview'); // no rolling period published
    expect(o).toContain('n/a');
    expect(o).toContain('Unavailable');
    expect(text(o)).not.toMatch(/\b0\b.*Commits/);
  });
  it('suppressed months get a marker, partial months a hatched legend', () => {
    const m = get(render('suppressed'), 'monthly');
    expect(m).toContain('•••');
    expect(get(render('full'), 'monthly')).toContain('mo-hatch');
  });
  it('empty and failure datasets render without inventing data', () => {
    const empty = render('empty');
    expect(get(empty, 'monthly')).toContain('No data for this selection.');
    expect(get(empty, 'status')).toContain('Never synchronized');
    const failure = render('failure');
    expect(get(failure, 'status')).toContain('Last attempt failed');
    expect(get(failure, 'status')).toContain('Last fully successful query');
  });
  it('partial sync is visibly different from up to date', () => {
    const d = structuredClone(fx['full']!);
    d.sync = { ...d.sync, state: 'partial', lastPartialSyncAt: d.sync.lastAttemptAt };
    const partial = renderAll(d, { preview: true });
    expect(get(partial, 'status')).toContain('◐');
    expect(get(partial, 'status')).toContain('Partially updated');
  });
});

describe('extreme and unusual values', () => {
  it('formats huge numbers with grouping per language and shows negative growth', () => {
    const analytics = withHistory('extreme');
    expect(get(analytics, 'analytics', 'en')).toContain('4,000,000,000,000,000');
    expect(get(analytics, 'analytics', 'pt-BR')).toContain('4.000.000.000.000.000');
    expect(text(get(withHistory('negative'), 'analytics'))).toMatch(/-1,234,567/);
  });
  it('keeps the two language distributions apart with their own unit labels and a note', () => {
    const a = get(render('languages'), 'analytics', 'en');
    expect(a).toContain('Languages present in repositories (bytes)');
    expect(a).toContain('Languages of authored changes (modified lines)');
    expect(a).toContain('do not measure proficiency');
  });
  it('lists records as collected history and shows ties and lower bounds', () => {
    const t = text(get(render('ties'), 'analytics'));
    expect(t).toContain('collected history');
    expect(t).toMatch(/2025-03-02 \(\+2 tied periods\)/);
    const d = structuredClone(fx['full']!);
    d.records = [
      {
        ...d.records[0]!,
        status: 'incomplete',
        coverage: { ...d.records[0]!.coverage, complete: false },
      },
    ];
    expect(text(get(renderAll(d, { preview: true }), 'analytics'))).toContain('≥ 4');
  });
  it('escapes markup-like text and long labels cannot break the file', () => {
    for (const r of render('full'))
      expect(r.svg).not.toMatch(
        /<(?!\/?(svg|title|desc|style|rect|text|g|line|circle|path|defs|pattern)\b)[a-zA-Z]/,
      );
  });
});

describe('selective generation by hash', () => {
  it('returns nothing to write when the content did not change, and only affected files otherwise', () => {
    const first = renderAll(fx['full'], { preview: true });
    const previous = Object.fromEntries(first.map((r) => [r.path, r.hash]));
    expect(renderSelective(fx['full'], { preview: true }, previous).changed).toEqual([]);
    const changed = renderSelective(fx['languages'], { preview: true }, previous);
    expect(changed.changed.length).toBeGreaterThan(0);
    expect(
      changed.changed.every(
        (r) =>
          r.path.includes('analytics') ||
          r.path.includes('overview') ||
          r.path.includes('monthly') ||
          r.path.includes('status'),
      ),
    ).toBe(true);
    expect(changed.changed.some((r) => r.path.includes('banner'))).toBe(false); // the banner is data independent
  });
});

describe('F33: deterministic records, yearly granularity, and annual history', () => {
  it('includes yearly records and sorts records deterministically regardless of input order', () => {
    const base = structuredClone(fx['full']!);
    const yearRec = {
      metric: 'commitsObserved' as const,
      window: { kind: 'history' as const },
      granularity: 'year' as const,
      status: 'observed' as const,
      value: 420,
      periods: ['2025'],
      tieCount: 1,
      coverage: structuredClone(base.records[0]!.coverage),
    };
    const perYearRec = {
      ...yearRec,
      window: { kind: 'year' as const, year: 2025 },
      granularity: 'month' as const,
      value: 95,
      periods: ['2025-11'],
    };
    const a = structuredClone(base);
    a.records = [...base.records, yearRec, perYearRec];
    const b = structuredClone(base);
    b.records = [perYearRec, yearRec, ...[...base.records].reverse()];

    const svgA = get(renderAll(a, { preview: true }), 'analytics', 'en');
    const svgB = get(renderAll(b, { preview: true }), 'analytics', 'en');
    expect(svgA).toBe(svgB);
    expect(svgA).toContain('420');
    expect(svgA).toContain('2025');
    expect(svgA).toContain('Lines modified');
  });
});
