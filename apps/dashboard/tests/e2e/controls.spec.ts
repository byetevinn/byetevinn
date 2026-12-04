import { expect, test } from '@playwright/test';

const BASE = 'http://127.0.0.1:4173/byetevinn/';

test.describe('Controls, targets and scroll-padding (#131/#28)', () => {
  test('scroll-padding-top follows the real header height (desktop and mobile)', async ({
    page,
  }) => {
    for (const width of [360, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${BASE}?area=overview&lang=en`);
      await expect(page.getByRole('main')).toBeVisible();
      const m = await page.evaluate(() => ({
        header: document.querySelector('header')!.getBoundingClientRect().height,
        padding: parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop),
      }));
      expect(m.padding, `padding >= header at ${width}`).toBeGreaterThanOrEqual(m.header);
      expect(m.padding - m.header, `padding gap at ${width}`).toBeLessThanOrEqual(12);
    }
  });

  test('interactive targets meet 32px desktop / 44px mobile', async ({ page }) => {
    for (const [width, min] of [
      [1440, 32],
      [360, 44],
    ] as const) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${BASE}?area=overview&lang=en`);
      await expect(page.getByRole('main')).toBeVisible();
      const small = await page.evaluate((limit) => {
        return [...document.querySelectorAll('button, a[href], [role=radio]')]
          .filter((e) => !e.matches('a[href="#main-content"]'))
          .map((e) => ({
            name: (e.getAttribute('aria-label') ?? e.textContent ?? '').trim().slice(0, 30),
            w: e.getBoundingClientRect().width,
            h: e.getBoundingClientRect().height,
          }))
          .filter((x) => x.w > 0 && (x.h < limit || x.w < limit));
      }, min);
      expect(small, `targets < ${min}px at ${width}`).toEqual([]);
    }
  });
});
