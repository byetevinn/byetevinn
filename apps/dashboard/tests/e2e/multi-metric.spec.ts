import { expect, test } from '@playwright/test';

const AB = 'compare=periods&af=2026-01-29&at=2026-02-04&bf=2026-01-22&bt=2026-01-28';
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

test('keyboard: open picker, toggle chips, grouped mode and URL round trip (EN)', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/byetevinn/?area=activity&granularity=day&${AB}&lang=en`);
  const toggle = page.getByRole('button', { name: /Several metrics/ });
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  const group = page.getByRole('group', { name: 'Selected metrics' });
  const prs = group.getByRole('button', { name: /PRs created/ });
  await prs.focus();
  await page.keyboard.press('Space');
  await expect(prs).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(/metrics=/);
  // grouped by default for eligible events: one "Selected events" series, no unique-delivery claim
  await expect(
    page.getByRole('region', { name: /Comparison chart A\/B: Selected events/ }),
  ).toBeVisible();
  await expect(
    page.getByText(/Not unique deliveries and not official contributions/),
  ).toBeVisible();

  // switching to separate keeps one series per metric
  await page.getByRole('radio', { name: 'Separate' }).click();
  await expect(page).toHaveURL(/cmode=separate/);
  await expect(page.getByRole('region', { name: /Comparison chart A\/B/ })).toHaveCount(2); // commits and pull requests are different units

  // back/forward and reload restore the selection
  await page.goBack();
  await expect(page).not.toHaveURL(/cmode=separate/);
  await page.reload();
  await expect(page.getByRole('button', { name: /Several metrics \(2\)/ })).toBeVisible();
});

test('official contributions cannot be grouped with events: explained, grouped disabled', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(
    `/byetevinn/?area=activity&granularity=day&${AB}&lang=en&metrics=officialContributions,commitsObserved`,
  );
  const grouped = page.getByRole('radio', { name: 'Grouped' });
  await expect(grouped).toHaveAttribute('aria-disabled', 'true');
  await expect(
    page.getByText('Official contributions are never added to observed events.'),
  ).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Separate' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
});

test('different units are drawn in separate charts (PT-BR)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(
    `/byetevinn/?area=activity&granularity=day&${AB}&lang=pt-BR&metrics=commitsObserved,linesAdded&cmode=separate`,
  );
  await expect(page.getByTestId('comparison-chart')).toHaveCount(2);
  await expect(page.getByText(/nunca em um eixo compartilhado/)).toBeVisible();
});

test('presets 7×7 and today × yesterday resolve from the snapshot reference date', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/byetevinn/?area=activity&granularity=day&compare=last7&lang=en');
  await expect(page.getByTestId('comparison-chart').first()).toBeVisible();
  await expect(page.getByText('2026-01-29 → 2026-02-04').first()).toBeVisible();
  await page.goto('/byetevinn/?area=activity&scenario=large&granularity=day&compare=today&lang=en');
  await expect(page.getByText('a period is still open', { exact: false })).toBeVisible();
});

for (const theme of ['light', 'dark'] as const) {
  test(`8 viewports without horizontal overflow, reduced motion, ${theme}`, async ({ browser }) => {
    const ctx = await browser.newContext({ colorScheme: theme, reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    for (const [w, h] of VIEWPORTS) {
      await page.setViewportSize({ width: w, height: h });
      await page.goto(
        `/byetevinn/?area=activity&granularity=day&${AB}&lang=en&metrics=commitsObserved,prsCreated`,
      );
      await expect(page.getByTestId('comparison-chart').first()).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(overflow, `${w}x${h}`).toBe(false);
      if (w <= 390) {
        const chip = page
          .getByRole('group', { name: 'Selected metrics' })
          .getByRole('button')
          .first();
        const box = (await chip.boundingBox())!;
        expect(box.height, 'touch target').toBeGreaterThanOrEqual(43);
      }
    }
    await ctx.close();
  });
}

test('grouped without A/B: one aggregated series, its own totals and its composition (B11)', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(
    '/byetevinn/?area=activity&lang=en&metrics=commitsObserved,prsCreated,reviewsSubmitted',
  );
  // Selected events chart + stats panel are named after the aggregated series, not the first metric.
  await expect(page.getByRole('region', { name: 'Selected events' })).toBeVisible();
  await expect(
    page.getByLabel('Totals and highlights for the selected periods: Selected events'),
  ).toBeVisible();
  await expect(page.getByText(/Selected events = /)).toContainText('Commits');
  // reviews carry no value in the early months but are published later: still grouped, honestly.
  await expect(page.getByTestId('comparison-chart')).toHaveCount(0);
});
