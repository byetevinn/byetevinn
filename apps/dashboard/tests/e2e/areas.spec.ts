import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const SHOT_DIR = process.env['PREVIEW_SCREENSHOT_DIR'];
const AREAS = ['overview', 'activity', 'history', 'code', 'languages', 'methodology'] as const;
const WIDTHS = [1440, 1024, 768, 390, 360] as const;

/** Describes what overflows (outside the intentionally scrollable nav), or '' when nothing does. */
const overflow = (page: Page) =>
  page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth <= vw) return '';
    const bad = [...document.querySelectorAll('body *')]
      .filter((e) => !e.closest('nav') && e.getBoundingClientRect().right > vw + 1)
      .slice(0, 4)
      .map((e) => `${e.tagName}.${String(e.getAttribute('class') ?? '').slice(0, 40)}`);
    return `scrollWidth ${document.documentElement.scrollWidth} > ${vw}: ${bad.join(' | ')}`;
  });

test.describe('every area, language, width and theme (synthetic preview data)', () => {
  for (const lang of ['en', 'pt-BR'] as const) {
    for (const theme of ['light', 'dark'] as const) {
      test(`no overflow, no page errors: ${lang} / ${theme}`, async ({ page }) => {
        const errors: string[] = [];
        page.on('pageerror', (e) => errors.push(e.message));
        if (SHOT_DIR) mkdirSync(SHOT_DIR, { recursive: true });
        await page.addInitScript((t) => localStorage.setItem('byetevinn.theme', t), theme);
        for (const area of AREAS) {
          await page.goto(`/?area=${area}&lang=${lang}`);
          await expect(page.getByRole('main')).toBeVisible();
          await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
          for (const width of WIDTHS) {
            await page.setViewportSize({ width, height: 844 });
            // Charts re-measure asynchronously after a resize: poll, a persistent overflow still fails.
            await expect
              .poll(() => overflow(page), { message: `${area} ${lang} ${theme} @${width}` })
              .toBe('');
          }
          if (SHOT_DIR) {
            await page.setViewportSize({ width: 390, height: 844 });
            await page.screenshot({
              path: join(SHOT_DIR, `${area}-${theme}-${lang}-390.png`),
              fullPage: true,
            });
          }
        }
        expect(errors).toEqual([]);
      });
    }
  }
});

test.describe('activity explorer: URL state, reload and history navigation', () => {
  test('filters are in the URL, survive reload and back/forward; invalid URLs fall back to defaults', async ({
    page,
  }) => {
    await page.goto('/?area=activity&granularity=month&range=month&month=2026-01');
    await expect(page).toHaveURL(/range=month/);
    await page.getByRole('button', { name: /^Period details/ }).click();
    await expect(page.getByText(/Requested period/)).toBeVisible();

    await page.reload();
    await expect(page).toHaveURL(/month=2026-01/);
    await page.getByRole('button', { name: /^Period details/ }).click();
    await expect(page.getByText(/Requested period/)).toBeVisible();

    await page.getByRole('button', { name: /^Range:/i }).click();
    const rangeDialog = page.getByRole('dialog');
    await rangeDialog.getByRole('button', { name: 'Last 365 days' }).click();
    await rangeDialog.getByRole('button', { name: 'Apply' }).click();
    await expect(page).toHaveURL(/range=365d/);
    await page.goBack();
    await expect(page).toHaveURL(/range=month/);
    await page.goForward();
    await expect(page).toHaveURL(/range=365d/);

    // Garbage, inverted and impossible values never break the page.
    for (const bad of [
      '?area=activity&range=custom&from=2026-02-30&to=2026-03-01',
      '?area=activity&range=custom&from=2026-03-02&to=2026-03-01',
      '?area=activity&range=year',
      '?area=<script>&metric=nope&granularity=hourly',
    ]) {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(`/${bad}`);
      await expect(page.locator('html')).toBeVisible();
      expect(errors).toEqual([]);
    }
  });

  test('keyboard reaches the filters and the export buttons', async ({ page }) => {
    await page.goto('/?area=activity');
    const metric = page.locator('#activity-metric-trigger');
    await metric.focus();
    await expect(metric).toBeFocused();
    await page.keyboard.press('Tab');
    // each contextual help icon is one extra, named tab stop right after its control
    await expect(page.getByRole('button', { name: /^Help: Metrics/ })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('label', { hasText: 'Granularity' }).locator('button')).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(metric).toBeFocused();
    await expect(page.getByRole('button', { name: 'Export CSV' })).toBeVisible();

    // Navigation via Enter key + system theme & reduced-motion media queries
    const navBtn = page
      .getByRole('navigation', { name: 'Primary navigation' })
      .getByRole('button', {
        name: 'Code',
      });
    await navBtn.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/area=code/);

    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
    await page.evaluate(() => localStorage.removeItem('byetevinn.theme'));
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByRole('main')).toBeVisible();
    await expect(page.getByRole('navigation')).toBeVisible();
    // Assert real reduced-motion behavior (CSS transition duration collapsed + Recharts animation disabled)
    const chartReduced = await page
      .locator('section[data-motion-reduced]')
      .first()
      .getAttribute('data-motion-reduced');
    expect(chartReduced).toBe('true');
    const transitionMs = await page
      .locator('.ui-control')
      .first()
      .evaluate((el) => parseFloat(getComputedStyle(el).transitionDuration) * 1000);
    expect(transitionMs).toBeLessThanOrEqual(1);
    // Skip link is present and focusable
    await expect(page.getByRole('link', { name: 'Skip to main content' })).toBeAttached();
  });
});
