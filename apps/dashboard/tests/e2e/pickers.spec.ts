import { expect, test } from '@playwright/test';

const BASE = 'http://127.0.0.1:4173/byetevinn/';
const PAGES = ['?area=activity&compare=years', '?area=history'] as const;

test.describe('Shared listbox pickers (#131/#26/#27)', () => {
  for (const [width, min] of [
    [1440, 32],
    [360, 44],
  ] as const) {
    test(`every picker has icon on trigger and options, ${min}px targets (${width}px)`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      for (const q of PAGES) {
        await page.goto(`${BASE}${q}&lang=en`);
        await expect(page.getByRole('main')).toBeVisible();
        const triggers = page.locator('main button[aria-haspopup=listbox]');
        await expect(triggers.first()).toBeVisible();
        const count = await triggers.count();
        expect(count, q).toBeGreaterThan(0);
        for (let i = 0; i < count; i++) {
          const t = triggers.nth(i);
          await t.scrollIntoViewIfNeeded();
          await expect(t.locator('svg').first()).toBeVisible();
          expect((await t.boundingBox())!.height).toBeGreaterThanOrEqual(min - 1);
          await t.click();
          const options = page.getByRole('listbox').getByRole('option');
          for (const o of await options.all()) {
            await expect(o.locator('svg').first()).toBeVisible();
            await expect(o).not.toBeEmpty();
          }
          const box = (await page.getByRole('listbox').boundingBox())!;
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width).toBeLessThanOrEqual(width);
          await page.keyboard.press('Escape');
          await expect(t).toBeFocused();
        }
      }
    });
  }

  test('compare mode and granularity selections persist in the URL', async ({ page }) => {
    await page.goto(`${BASE}?area=activity&lang=en`);
    await page.getByRole('button', { name: /^Granularity/ }).click();
    await page.getByRole('option', { name: /^Annual/ }).click();
    await expect(page).toHaveURL(/granularity=year/);
    await page.getByRole('button', { name: /^Compare/ }).click();
    await page.getByRole('option', { name: /^Two years/ }).click();
    await expect(page).toHaveURL(/compare=years/);
    await page.reload();
    await expect(page.getByRole('button', { name: /^Granularity/ })).toContainText('Annual');
  });

  test('calendar presets and modes show icons and keep text', async ({ page }) => {
    await page.goto(`${BASE}?area=overview&lang=en`);
    await page.locator('button[aria-haspopup=dialog]').first().click();
    const dialog = page.getByRole('dialog');
    const presets = dialog.getByRole('button', { name: /days|month|year|history/i });
    for (const b of (await presets.all()).slice(0, 8)) {
      await expect(b.locator('svg').first()).toBeVisible();
      await expect(b).not.toBeEmpty();
    }
    for (const r of await dialog.getByRole('radio').all()) {
      await expect(r.locator('svg').first()).toBeVisible();
    }
  });
});
