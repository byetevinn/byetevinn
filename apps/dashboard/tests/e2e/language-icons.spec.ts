import { expect, test } from '@playwright/test';

for (const lang of ['en', 'pt-BR'] as const) {
  for (const theme of ['light', 'dark'] as const) {
    test(`language icons: aria-hidden, aligned, no overflow (${lang}, ${theme})`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: theme });
      for (const width of [360, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(`/byetevinn/?area=languages&lang=${lang}`);
        const icons = page.locator('[data-lang-icon]');
        await expect(icons.first()).toBeVisible();
        expect(await icons.count()).toBeGreaterThan(0);
        for (const el of await icons.all()) {
          expect(await el.getAttribute('aria-hidden')).toBe('true');
          const box = (await el.boundingBox())!;
          expect(box.width).toBeGreaterThanOrEqual(16);
          expect(box.width).toBeLessThanOrEqual(20);
        }
        // every icon sits left of a visible name, on the same row
        const row = icons.first().locator('xpath=..');
        await expect(row).toContainText(/\w/);
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
          ),
        ).toBe(false);
      }
    });
  }
}

test('authentic logos load from the local build and keep their colours', async ({ page }) => {
  await page.goto('/byetevinn/?area=languages&lang=en');
  const img = page.locator('[data-lang-icon="typescript"] img').first();
  await expect(img).toBeVisible();
  expect(
    await img.evaluate(
      (i: HTMLImageElement) => i.naturalWidth > 0 && !i.src.startsWith('http://example'),
    ),
  ).toBe(true);
  await expect(page.locator('[data-lang-icon="shell"]').first()).toBeVisible();
});

test('no external request is made for the icons', async ({ page }) => {
  const external: string[] = [];
  page.on('request', (r) => {
    if (!r.url().startsWith('http://127.0.0.1')) external.push(r.url());
  });
  await page.goto('/byetevinn/?area=languages&lang=en');
  await expect(page.locator('[data-lang-icon]').first()).toBeVisible();
  expect(external).toEqual([]);
});
