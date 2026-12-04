// @vitest-environment jsdom
import '../../../../tests/helpers/setup.js';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { HELP_KEYS, HELP_TOPICS } from '../../i18n/help-keys.js';
import { tr } from '../../i18n/i18n.js';
import { HelpTip } from '../HelpTip.js';
import { placeHelp } from '../help-placement.js';

afterEach(cleanup);

describe('help texts (EN/PT-BR parity)', () => {
  it('both languages define exactly the same keys, none empty, every topic complete', () => {
    expect(Object.keys(HELP_KEYS.en).sort()).toEqual(Object.keys(HELP_KEYS['pt-BR']).sort());
    for (const lang of ['en', 'pt-BR'] as const) {
      for (const [k, v] of Object.entries(HELP_KEYS[lang]))
        expect(v.trim(), `${lang} ${k}`).not.toBe('');
      for (const t of HELP_TOPICS) {
        for (const part of ['t', 's', 'l'])
          expect(HELP_KEYS[lang][`help.${t}.${part}`], `${lang} ${t}.${part}`).toBeTruthy();
        expect(HELP_KEYS[lang][`help.${t}.s`]!.length, `${t} short`).toBeLessThanOrEqual(130);
      }
    }
    // Portuguese texts are really translated, not copies of the English ones.
    for (const t of HELP_TOPICS) {
      expect(HELP_KEYS['pt-BR'][`help.${t}.l`]).not.toBe(HELP_KEYS.en[`help.${t}.l`]);
    }
  });

  it('never carries private identifiers or real numbers', () => {
    const all = JSON.stringify(HELP_KEYS);
    expect(all).not.toMatch(/https?:\/\/|@|\d{3,}/);
  });
});

describe('placeHelp', () => {
  const vp = { width: 390, height: 700 };
  it('stays inside the viewport and flips above when below has no room', () => {
    const nearBottom = placeHelp(
      { left: 370, top: 650, right: 390, bottom: 670 },
      { width: 320, height: 120 },
      vp,
    );
    expect(nearBottom.above).toBe(true);
    expect(nearBottom.left).toBeGreaterThanOrEqual(8);
    expect(nearBottom.left + 320).toBeLessThanOrEqual(vp.width - 8);
    expect(nearBottom.top).toBeGreaterThanOrEqual(8);
    const top = placeHelp(
      { left: 10, top: 20, right: 30, bottom: 40 },
      { width: 320, height: 120 },
      vp,
    );
    expect(top.above).toBe(false);
    expect(top.left).toBe(8);
  });
});

describe('HelpTip interaction', () => {
  it('has an accessible name, shows the short text on hover/focus and the full text on click', () => {
    render(<HelpTip lang="en" topic="compare" />);
    const btn = screen.getByRole('button', { name: /Help: Comparing A and B/ });
    fireEvent.mouseEnter(btn);
    expect(screen.getByRole('tooltip').textContent).toBe(tr('en', 'help.compare.s'));
    expect(btn.getAttribute('aria-describedby')).toBe(screen.getByRole('tooltip').id);
    fireEvent.mouseLeave(btn);
    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.focus(btn);
    expect(screen.getByRole('tooltip')).toBeTruthy();
    fireEvent.click(btn);
    const dialog = screen.getByRole('dialog', { name: 'Comparing A and B' });
    expect(dialog.textContent).toContain(tr('en', 'help.compare.l'));
    expect(screen.queryByRole('tooltip')).toBeNull();
    expect(btn.getAttribute('aria-expanded')).toBe('true');
  });

  it('Escape closes the popover and gives focus back; outside click closes too (PT-BR)', () => {
    render(
      <div>
        <HelpTip lang="pt-BR" topic="status" />
        <p>fora</p>
      </div>,
    );
    const btn = screen.getByRole('button', { name: /Ajuda: Zero, parcial, n\/d e suprimido/ });
    fireEvent.click(btn);
    const dialog = screen.getByRole('dialog');
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(btn);
    fireEvent.click(btn);
    fireEvent.mouseDown(screen.getByText('fora'));
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(btn);
    fireEvent.click(screen.getByRole('button', { name: 'Fechar ajuda' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(btn);
  });
});
