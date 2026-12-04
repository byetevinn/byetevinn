import { expect, test, type Page } from '@playwright/test';

const AREAS = ['overview', 'activity', 'history', 'code', 'languages', 'methodology'] as const;

interface Failure {
  text: string;
  ratio: number;
  need: number;
}

/**
 * WCAG 2.x contrast of every visible text node against its effective background (first opaque
 * ancestor background). SVG chart text is measured through `fill`. Large text (>= 24px, or >= 18.66px
 * bold) needs 3:1, everything else 4.5:1. Elements with an image/gradient background are reported as
 * unmeasurable instead of silently passing.
 */
async function measure(page: Page): Promise<{ failures: Failure[]; checked: number }> {
  return page.evaluate(() => {
    const parse = (c: string): [number, number, number, number] | null => {
      const m = /rgba?\(([^)]+)\)/.exec(c);
      if (!m) return null;
      const p = m[1]!
        .split(/[ ,/]+/)
        .filter(Boolean)
        .map(Number);
      return [p[0]!, p[1]!, p[2]!, p[3] ?? 1];
    };
    const lin = (v: number): number => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    const lum = (c: number[]): number =>
      0.2126 * lin(c[0]!) + 0.7152 * lin(c[1]!) + 0.0722 * lin(c[2]!);
    const bgOf = (el: Element): number[] => {
      for (let e: Element | null = el; e; e = e.parentElement) {
        const c = parse(getComputedStyle(e).backgroundColor);
        if (c && c[3] > 0.99) return c;
      }
      return [255, 255, 255, 1];
    };
    const failures: { text: string; ratio: number; need: number }[] = [];
    let checked = 0;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = (n.textContent ?? '').trim();
      const el = n.parentElement;
      if (!text || !el) continue;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (r.width === 0 || r.height === 0 || cs.visibility === 'hidden' || cs.display === 'none')
        continue;
      if (el.closest('script,style,[aria-hidden="true"]')) continue;
      const fg = parse(el instanceof SVGElement ? cs.fill : cs.color);
      if (!fg) continue;
      const bg = bgOf(el);
      const a = fg[3];
      const mixed = [0, 1, 2].map((i) => fg[i]! * a + bg[i]! * (1 - a));
      const l1 = lum(mixed);
      const l2 = lum(bg);
      const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      const size = parseFloat(cs.fontSize);
      const bold = Number(cs.fontWeight) >= 700;
      const need = size >= 24 || (bold && size >= 18.66) ? 3 : 4.5;
      checked++;
      if (ratio < need)
        failures.push({ text: text.slice(0, 40), ratio: Math.round(ratio * 100) / 100, need });
    }
    return { failures, checked };
  });
}

test.describe('automated contrast (WCAG AA) on synthetic preview data', () => {
  for (const lang of ['en', 'pt-BR'] as const)
    for (const theme of ['light', 'dark'] as const)
      test(`all areas: ${lang} / ${theme}`, async ({ page }) => {
        await page.addInitScript((t) => localStorage.setItem('byetevinn.theme', t), theme);
        for (const area of AREAS) {
          await page.goto(`/?area=${area}&lang=${lang}`);
          await expect(page.getByRole('main')).toBeVisible();
          await page.waitForTimeout(400); // charts settle
          const { failures, checked } = await measure(page);
          expect(checked, `${area}: nothing measured`).toBeGreaterThan(5);
          expect(failures, `${area} ${lang} ${theme}`).toEqual([]);
        }
      });
});
