import { expect, test, type Page } from '@playwright/test';

const VIEWPORTS = [
  [360, 640],
  [390, 844],
  [768, 1024],
  [1024, 768],
  [1280, 720],
  [1440, 900],
  [1920, 1080],
  [2560, 1440],
] as const;

const AREAS = ['overview', 'activity', 'history', 'code', 'languages', 'methodology'] as const;

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);

test.describe('Progressive disclosure (B12 refinement, synthetic fixtures)', () => {
  test('overview: one in-progress indication, no repeated card badges, details in a popover (EN)', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/byetevinn/?area=overview&scenario=openPeriod&ovp=this-month&lang=en');
    await expect(page.getByTestId('period-scope')).toBeVisible();
    await expect(page.getByTestId('period-in-progress')).toHaveCount(1);
    // an open month ends at the reference date: that is not a divergence
    await expect(page.getByTestId('period-scope').getByRole('status')).not.toContainText('differs');
    // routine badges are not repeated on the 8 cards
    const cards = page.locator('article');
    await expect(cards).toHaveCount(8);
    await expect(page.locator('article', { hasText: 'Observed' })).toHaveCount(0);
    await expect(page.locator('article', { hasText: 'Partial (period in progress)' })).toHaveCount(
      0,
    );
    // no timestamps repeated in the page body: they live in the global status popover
    await expect(page.locator('main').getByText('Last fully successful query')).toHaveCount(0);
    await page.getByRole('button', { name: /^Period details/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Period and coverage' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('Source coverage')).toBeVisible();
    await expect(dialog.getByText('Open (in progress)')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('button', { name: /^Period details/ })).toBeFocused();
  });

  test('history and code: independent scopes show the open state once, never per card', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    for (const area of ['history', 'code'] as const) {
      for (const scenario of ['full', 'openPeriod', 'visual']) {
        await page.goto(`/byetevinn/?area=${area}&lang=en&scenario=${scenario}`);
        await expect(page.locator('main h2').first()).toBeVisible();
        const chips = await page.getByTestId('period-in-progress').count();
        expect(chips, `${area}/${scenario}`).toBeLessThanOrEqual(1);
        if (chips === 1)
          await expect(
            page.locator('article', { hasText: 'Partial (period in progress)' }),
          ).toHaveCount(0);
      }
    }
  });

  test('closed period: no in-progress badge; coverage warning is a different axis (PT-BR)', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/byetevinn/?area=overview&scenario=full&lang=pt-BR&ovp=month:2025-11');
    await expect(page.getByTestId('period-scope')).toBeVisible();
    await expect(page.getByTestId('period-in-progress')).toHaveCount(0);
    await page.goto('/byetevinn/?area=overview&scenario=partial&lang=pt-BR');
    await expect(page.getByTestId('period-scope').getByRole('status')).toContainText(
      'Algumas fontes não estão completas',
    );
  });

  test('a failed sync is shown as failed with its own timestamps, never as up to date (synthetic)', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/byetevinn/?area=overview&lang=en&scenario=failure');
    const status = page.getByTestId('sync-status');
    await expect(status).toHaveAttribute('data-sync-state', 'failed');
    await status.getByRole('button').click();
    const dialog = page.getByRole('dialog', { name: 'Data synchronization' });
    await expect(dialog.getByText('Last attempt failed', { exact: true })).toBeVisible();
    await expect(dialog.getByText('Last attempt', { exact: true })).toBeVisible();
    await expect(dialog.getByText('Last fully successful query')).toBeVisible();
  });

  test('global sync status sits by refresh, opens by mouse and keyboard, shows each timestamp meaning', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/byetevinn/?area=activity&lang=en');
    const status = page.getByTestId('sync-status');
    await expect(status).toBeVisible();
    const trigger = status.getByRole('button');
    await trigger.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Data synchronization' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('Snapshot reference')).toBeVisible();
    await expect(dialog.getByText('An attempt is not a successful update.')).toBeVisible();
    await expect(dialog.getByText(/America\/Sao_Paulo/)).toBeVisible();
    const box = (await dialog.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(1280);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
    // the status is shown once, in the header only
    await expect(page.locator('[data-testid="sync-status"]')).toHaveCount(1);
  });

  test('activity: requested/represented live in the popover; divergence stays visible as a short warning', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/byetevinn/?area=activity&granularity=day&lang=en');
    await expect(page.getByTestId('selection-summary')).toBeVisible();
    await expect(page.getByText('Requested period', { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: /^Period details/ }).click();
    await expect(page.getByText('Requested period', { exact: true })).toBeVisible();
    await expect(page.getByRole('dialog').getByText('Granularity')).toBeVisible();
    await page.keyboard.press('Escape');
    // monthly, requested = represented, last month still open: ONE in-progress chip and no coverage warning
    await page.goto(
      '/byetevinn/?area=activity&granularity=month&range=custom&from=2025-12-01&to=2031-01-01&lang=en',
    );
    const summary = page.getByTestId('selection-summary');
    await expect(summary.getByTestId('period-in-progress')).toHaveCount(1);
    await expect(summary.getByRole('status')).toHaveCount(0);
    // daily default: the reference day is not published yet, so requested != represented stays visible
    await page.goto('/byetevinn/?area=activity&granularity=day&lang=en');
    await expect(page.getByTestId('selection-summary').getByRole('status')).toContainText(
      'differs from the requested',
    );
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`8 viewports × 6 areas × EN/PT: header fits, no overflow, popover stays inside, ${theme}`, async ({
      browser,
    }) => {
      test.setTimeout(120_000);
      const ctx = await browser.newContext({ colorScheme: theme, reducedMotion: 'reduce' });
      const page = await ctx.newPage();
      for (const [w, h] of VIEWPORTS) {
        await page.setViewportSize({ width: w, height: h });
        for (const lang of ['en', 'pt-BR'] as const) {
          for (const area of AREAS) {
            await page.goto(`/byetevinn/?area=${area}&lang=${lang}&scenario=openPeriod`);
            await expect(page.getByTestId('sync-status')).toBeVisible();
            expect(await overflow(page), `${area} ${lang} ${w}x${h}`).toBe(false);
            const header = (await page.locator('header').boundingBox())!;
            expect(header.x).toBe(0);
          }
        }
        // popover geometry on the densest area
        await page.goto('/byetevinn/?area=overview&lang=pt-BR&scenario=openPeriod');
        await page.getByTestId('sync-status').getByRole('button').click();
        const d = (await page.getByRole('dialog').boundingBox())!;
        expect(d.x, `${w}`).toBeGreaterThanOrEqual(0);
        expect(d.x + d.width, `${w}`).toBeLessThanOrEqual(w);
        await page.keyboard.press('Escape');
        if (w <= 390) {
          const trg = (await page.getByTestId('sync-status').getByRole('button').boundingBox())!;
          expect(trg.height, 'touch target').toBeGreaterThanOrEqual(43);
          expect(trg.width, 'touch target').toBeGreaterThanOrEqual(43);
        }
      }
      await ctx.close();
    });
  }
});
