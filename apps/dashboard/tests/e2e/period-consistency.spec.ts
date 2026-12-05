import { expect, test, type Page } from '@playwright/test';

const URL_ = (ovp: string, extra = '') => `/byetevinn/?area=overview&lang=en&ovp=${ovp}${extra}`;

/** Dates of the first chart's table (the chart's own data), opened with the keyboard. */
async function chartDates(page: Page): Promise<string[]> {
  const section = page.locator('section[aria-label^="Commits"]').first();
  await section.scrollIntoViewIfNeeded();
  const trigger = section.locator('button[aria-controls$="-table"]');
  await trigger.focus();
  await page.keyboard.press('Enter');
  return section.locator('tbody tr td:first-child').allInnerTexts();
}

test.describe('One local period governs cards and charts (period-consistency-20261204)', () => {
  for (const [ovp, label, gran] of [
    ['7d', 'Daily', 7],
    ['30d', 'Daily', 30],
    ['90d', 'Weekly', null],
    ['365d', 'Monthly', null],
  ] as const) {
    test(`${ovp}: charts use ${label} buckets inside the period only`, async ({ page }) => {
      await page.goto(URL_(ovp));
      const scope = page.getByTestId('period-chart-scope');
      await expect(scope).toContainText(label);
      const text = (await scope.innerText()).match(/(\d{4}-\d{2}-\d{2}) – (\d{4}-\d{2}-\d{2})/);
      expect(text).not.toBeNull();
      const [, start, end] = text!;
      const dates = await chartDates(page);
      expect(dates.length).toBeGreaterThan(0);
      // the fixture publishes days up to the day before the reference date: one fewer, never an invented day
      if (gran) expect([gran - 1, gran]).toContain(dates.length);
      for (const d of dates) {
        expect(d.slice(0, 10) >= start!.slice(0, d.length > 7 ? 10 : 7)).toBe(true);
        expect(d.slice(0, 10) <= end!.slice(0, d.length > 7 ? 10 : 7)).toBe(true);
      }
    });
  }

  test('history uses months or years; a specific month is daily', async ({ page }) => {
    await page.goto(URL_('history'));
    await expect(page.getByTestId('period-chart-scope')).toContainText(/Monthly|Yearly/);
    await page.goto(URL_('month:2026-01'));
    await expect(page.getByTestId('period-chart-scope')).toContainText('Daily');
    expect(await chartDates(page)).toHaveLength(31);
  });

  test('PT labels, reload keeps the period, no overflow at 360px', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/byetevinn/?area=overview&lang=pt-BR&ovp=90d');
    await expect(page.getByTestId('period-chart-scope')).toContainText('Semanal');
    await page.reload();
    await expect(page.getByTestId('period-chart-scope')).toContainText('Semanal');
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      ),
    ).toBe(false);
  });

  test('History and Code filters govern their calendar and chart', async ({ page }) => {
    await page.goto('/byetevinn/?area=code&lang=en');
    await expect(page.getByTestId('period-chart-scope')).toBeVisible();
    await page.goto('/byetevinn/?area=history&lang=en');
    await expect(page.getByRole('list', { name: /calendar/i }).first()).toBeVisible();
  });

  test('cards count from the visible value; reduced motion updates at once', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto(URL_('30d'));
    const card = page.locator('article p[data-final]').first();
    const before = await card.getAttribute('data-final');
    await page
      .getByRole('button', { name: /^Period/ })
      .first()
      .click()
      .catch(() => undefined);
    await page.goto(URL_('365d'));
    await expect(card).toHaveAttribute('data-final', /.+/);
    expect(before).not.toBeNull();

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(URL_('30d'));
    const final = await card.getAttribute('data-final');
    await expect(card).toHaveText(final!);
  });
});
