import { expect, test, type Page } from '@playwright/test';

/** #162 matrix gaps not covered elsewhere: year × year, 7×7 and touch legend, always multi-metric. */
const M = 'prsCreated,commitsObserved,linesAdded';
const charts = (page: Page) => page.getByTestId('comparison-chart');
const BASE = '/byetevinn/?area=activity&lang=en';

for (const cmode of ['grouped', 'separate'] as const) {
  test(`two years, annual granularity, 3 metrics (${cmode}): series per metric, honest summary, reload keeps it`, async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${BASE}&granularity=year&compare=years&metrics=${M}&cmode=${cmode}`);
    const wrappers = page.locator('.recharts-wrapper');
    await expect(wrappers.first()).toBeVisible();
    if (cmode === 'separate') await expect(wrappers).toHaveCount(3);
    else expect(await wrappers.count()).toBeLessThan(3);
    expect(await page.locator('main').innerText()).not.toMatch(/NaN|undefined|Infinity/);
    await page.reload();
    await expect(page.locator('.recharts-wrapper').first()).toBeVisible();
    expect(page.url()).toContain('compare=years');
    expect(errors).toEqual([]);
  });

  test(`7 × 7 preset, 3 metrics (${cmode}): complete days only, A and B legends per metric`, async ({
    page,
  }) => {
    await page.goto(`${BASE}&granularity=day&compare=last7&metrics=${M}&cmode=${cmode}`);
    await expect(charts(page).first()).toBeVisible();
    await expect(page.locator('[data-legend]')).toHaveCount(6);
    expect(await page.locator('main').innerText()).not.toMatch(/NaN|undefined|Infinity/);
  });
}

test.describe('touch', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  test('tapping a legend entry hides and shows that series without changing selection or URL', async ({
    page,
  }) => {
    await page.goto(`${BASE}&granularity=day&compare=last7&metrics=${M}&cmode=grouped`);
    const url = page.url();
    const entry = page.locator('[data-legend]').first();
    const pressed = await entry.getAttribute('aria-pressed');
    await entry.tap();
    await expect(entry).not.toHaveAttribute('aria-pressed', pressed ?? '');
    await entry.tap();
    await expect(entry).toHaveAttribute('aria-pressed', pressed ?? '');
    expect(page.url()).toBe(url);
    const box = await entry.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(24);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      ),
    ).toBe(false);
  });
});
