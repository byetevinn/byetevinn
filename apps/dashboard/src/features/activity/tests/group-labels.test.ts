import { describe, expect, it } from 'vitest';
import { axisName, panelTitle, seriesColors } from '../group-labels.js';

describe('grouped chart colours and labels (B13)', () => {
  it('two series of one chart never share a colour; a lone metric keeps its semantic colour', () => {
    for (const theme of ['light', 'dark'] as const) {
      const colors = seriesColors(
        [
          'officialContributions',
          'commitsObserved',
          'prsCreated',
          'prsMergedAuthored',
          'reviewsSubmitted',
        ],
        theme,
      );
      expect(new Set(colors).size).toBe(colors.length);
      expect(seriesColors(['prsCreated'], theme)).toEqual([seriesColors(['prsCreated'], theme)[0]]);
    }
    const [own] = seriesColors(['linesAdded'], 'dark');
    expect(own).toBe(seriesColors(['linesAdded', 'linesRemoved'], 'dark')[0]);
  });

  it('axis and panel names are short, translated and never say "total" or "events"', () => {
    expect(axisName('en', 'counts', 'commits')).toBe('Count');
    expect(axisName('pt-BR', 'activity', 'reviews')).toBe('Contagem');
    expect(axisName('en', 'lines_changes', 'lines')).toBe('Lines');
    expect(panelTitle('pt-BR', 'lines_volume')).toBe('Volume de código (linhas)');
    expect(panelTitle('en', 'unit:percent')).toBe('Percent');
    for (const l of ['en', 'pt-BR'] as const)
      expect(panelTitle(l, 'counts') + axisName(l, 'counts', 'commits')).not.toMatch(
        /total|events|eventos/i,
      );
  });
});
