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
      await page.waitForLoadState('networkidle');
      const small = await page.evaluate((limit) => {
        return [...document.querySelectorAll('button, a[href], [role=radio]')]
          .filter((e) => !e.matches('a[href="#main-content"], .sr-only'))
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

test.describe('Activity metric picker (#133)', () => {
  test('every option has icon, selection updates URL and picker fits mobile', async ({ page }) => {
    for (const width of [1440, 360]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${BASE}?area=activity&lang=en&theme=dark`);
      const trigger = page.getByTestId('metric-multiselect').getByRole('button').first();
      await expect(trigger.locator('svg').first()).toBeVisible();
      await trigger.click();
      const options = page.getByRole('listbox').getByRole('option');
      expect(await options.count()).toBe(15);
      for (const o of await options.all()) await expect(o.locator('svg').first()).toBeVisible();
      const box = await page.getByRole('listbox').boundingBox();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
      // single metric = clear all, then pick one; the list stays open while toggling
      const all = page.getByRole('checkbox', { name: /Clear all|Select all/ });
      await all.click(); // mixed -> all
      await all.click(); // all -> none
      await page.getByRole('option', { name: /^PRs created/ }).click();
      await expect(page).toHaveURL(/metric=prsCreated/);
      await expect(trigger).toContainText('PRs created');
      await page.keyboard.press('Escape');
      await expect(trigger).toBeFocused();
    }
  });
});
