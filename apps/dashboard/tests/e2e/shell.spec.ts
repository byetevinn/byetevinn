import { expect, test } from '@playwright/test';

const BASE = 'http://127.0.0.1:4173/byetevinn/';

test.describe('Global shell: container, language/theme, navigation (#131)', () => {
  test('container margins are 16/24/32px and the inner width caps at 1856px', async ({ page }) => {
    for (const [width, pad] of [
      [360, 16],
      [768, 24],
      [1440, 32],
      [2560, 32],
    ] as const) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${BASE}?area=overview&lang=en`);
      await expect(page.getByRole('main')).toBeVisible();
      for (const sel of ['header .ui-container', 'main.ui-container', 'footer .ui-container']) {
        const m = await page.evaluate((s) => {
          const el = document.querySelector(s)!;
          const cs = getComputedStyle(el);
          return {
            pad: parseFloat(cs.paddingLeft),
            padR: parseFloat(cs.paddingRight),
            inner: el.getBoundingClientRect().width - parseFloat(cs.paddingLeft) * 2,
          };
        }, sel);
        expect(m.pad, `${sel} @${width}`).toBe(pad);
        expect(m.padR, `${sel} right @${width}`).toBe(pad);
        expect(m.inner, `${sel} inner @${width}`).toBeLessThanOrEqual(1856 + 0.5);
      }
    }
    // Reference maximum reached on wide screens.
    const inner = await page.evaluate(() => {
      const el = document.querySelector('main.ui-container')!;
      return el.getBoundingClientRect().width - 64;
    });
    expect(inner).toBeCloseTo(1856, 0);
  });

  test('mobile navigation exposes all 6 areas, language has a stable 112px trigger, 3 theme modes', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto(`${BASE}?area=overview&lang=en`);
    await expect(page.getByRole('main')).toBeVisible();
    await page.getByRole('button', { name: /menu/i }).first().click();
    const nav = page.getByRole('navigation', { name: 'Primary navigation' });
    await expect(nav.getByRole('button')).toHaveCount(6);
    await page.keyboard.press('Escape');

    await page.setViewportSize({ width: 1440, height: 900 });
    for (const lang of ['en', 'pt-BR']) {
      await page.goto(`${BASE}?area=overview&lang=${lang}`);
      const w = (await page.getByRole('button', { name: /^(Language|Idioma):/ }).boundingBox())!;
      expect(Math.round(w.width)).toBe(112);
    }
    await expect(page.getByRole('radiogroup').first().getByRole('radio')).toHaveCount(3);
  });
});
