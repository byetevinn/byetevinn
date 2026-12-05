import { expect, test, type Page } from '@playwright/test';

/** Samples the first line path of the first overview chart on every frame for `ms` after `trigger`. */
async function samplePaths(
  page: Page,
  trigger: () => Promise<void>,
  ms: number,
): Promise<string[]> {
  await page.evaluate((span) => {
    const w = window as unknown as { __paths: string[] };
    w.__paths = [];
    const t0 = performance.now();
    const tick = () => {
      const p = document.querySelector('.recharts-line-curve, .recharts-area-curve');
      if (p) w.__paths.push(p.getAttribute('d') ?? '');
      if (performance.now() - t0 < span) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, ms);
  await trigger();
  await page.waitForTimeout(ms + 100);
  return page.evaluate(() => (window as unknown as { __paths: string[] }).__paths);
}

async function applyYear(page: Page): Promise<void> {
  await page.getByRole('button', { name: /Period:/i }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: 'Years' }).click();
  await dialog.getByRole('button', { name: '2025' }).click();
  await dialog.getByRole('button', { name: 'Apply' }).click();
}

test.describe('Real series update transitions (#25/#26 transition criterion)', () => {
  test('a period change animates the series through intermediate geometry', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/byetevinn/?area=overview&lang=en&ovp=30d');
    await expect(page.locator('.recharts-line-curve').first()).toBeVisible();
    await page.waitForTimeout(800);
    const initial = await page.locator('.recharts-line-curve').first().getAttribute('d');
    const paths = await samplePaths(page, () => applyYear(page), 1500);
    const final = paths[paths.length - 1];
    expect(final).not.toBe(initial);
    const distinct = new Set(paths.filter((p) => p && p !== initial && p !== final));
    expect(distinct.size, 'intermediate frames between old and new geometry').toBeGreaterThan(0);
  });

  test('reduced motion swaps the series at once, without intermediate frames', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/byetevinn/?area=overview&lang=en&ovp=30d');
    await expect(page.locator('.recharts-line-curve').first()).toBeVisible();
    const initial = await page.locator('.recharts-line-curve').first().getAttribute('d');
    const paths = await samplePaths(page, () => applyYear(page), 1200);
    const final = paths[paths.length - 1];
    expect(final).not.toBe(initial);
    const settle = paths.findIndex((p) => p === final);
    // after the new geometry first appears it never changes again (no tween)
    expect(paths.slice(settle).every((p) => p === final)).toBe(true);
    expect(new Set(paths.filter((p) => p && p !== initial && p !== final)).size).toBe(0);
  });
});
