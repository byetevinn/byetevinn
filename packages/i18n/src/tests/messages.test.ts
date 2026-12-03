import { describe, expect, it } from 'vitest';
import { METRIC_IDS } from '@byetevinn/contracts';
import {
  formatDuration,
  formatNumber,
  formatTimestamp,
  MESSAGES,
  METRIC_LABELS,
  t,
} from '../index.js';

describe('translations', () => {
  it('have exactly the same keys in both languages and no empty values', () => {
    expect(Object.keys(MESSAGES['pt-BR']).sort()).toEqual(Object.keys(MESSAGES.en).sort());
    for (const lang of ['en', 'pt-BR'] as const)
      for (const [k, v] of Object.entries(MESSAGES[lang]))
        expect(v.trim(), `${lang}:${k}`).not.toBe('');
  });
  it('label every catalog metric in both languages (parity with the contract)', () => {
    expect(Object.keys(METRIC_LABELS).sort()).toEqual([...METRIC_IDS].sort());
    for (const id of METRIC_IDS)
      expect(METRIC_LABELS[id].en && METRIC_LABELS[id]['pt-BR']).toBeTruthy();
  });
  it('falls back to English then to the key', () => {
    expect(t('pt-BR', 'nav.overview')).toBe('Visão geral');
    expect(t('en', 'does.not.exist')).toBe('does.not.exist');
  });
  it('formats numbers, durations and timestamps by locale and zone', () => {
    expect(formatNumber('en', 1234567.5, 1)).toBe('1,234,567.5');
    expect(formatNumber('pt-BR', 1234567.5, 1)).toBe('1.234.567,5');
    expect(formatDuration('en', 90_061)).toBe('1d 1h');
    expect(formatDuration('pt-BR', 5400)).toBe('1h 30min');
    expect(formatTimestamp('en', '2026-01-01T02:59:00Z')).toContain('Dec 31, 2025');
    expect(formatTimestamp('pt-BR', '2026-01-01T03:00:00Z')).toContain('BRT');
  });
});
