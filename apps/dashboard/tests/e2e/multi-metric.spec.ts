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

test('single control: one, many, all, clear all, one again; URL, back/forward and reload (EN)', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/byetevinn/?area=activity&granularity=day&${AB}&lang=en`);
  const trigger = page.getByTestId('metric-multiselect').getByRole('button').first();
  await expect(trigger).toContainText('Commits');
  // no duplicated section and no permanent chips below the filters
  await expect(page.getByRole('button', { name: /Several metrics/ })).toHaveCount(0);

  await trigger.focus();
  await page.keyboard.press('ArrowDown');
  const list = page.getByRole('listbox', { name: 'Selected metrics' });
  await expect(list).toBeVisible();
  await expect(list.getByRole('option')).toHaveCount(15);
  // toggling does not close the list
  await list.getByRole('option', { name: /PRs created/ }).click();
  await expect(list).toBeVisible();
  await expect(trigger).toContainText('2 metrics selected');
  await expect(page).toHaveURL(/metrics=/);
  await expect(
    page.getByRole('region', { name: /Comparison chart A\/B: Counts of work and activity/ }),
  ).toBeVisible();

  // mixed state, select all, clear all
  const all = page.getByRole('checkbox', { name: /Select all|Clear all/ });
  await expect(all).toHaveAttribute('aria-checked', 'mixed');
  await all.click();
  await expect(trigger).toContainText('All metrics (15)');
  await expect(all).toHaveAttribute('aria-checked', 'true');
  // every metric is selectable in both modes: nothing is blocked by unit, overlap or missing data
  await expect(page.getByRole('radio', { name: 'Grouped' })).not.toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await expect(page.getByRole('radio', { name: 'Separate' })).not.toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await all.click();
  await expect(trigger).toContainText('Select metrics');
  await expect(page).toHaveURL(/metrics=none/);
  await expect(page.getByTestId('empty-metrics')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Export CSV' })).toBeDisabled();

  // one again: nothing is chosen for the user, then a single pick restores the classic state
  await list.getByRole('option', { name: /Issues created/ }).click();
  await expect(trigger).toContainText('Issues created');
  await page.keyboard.press('Escape');
  await expect(list).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(page).toHaveURL(/metric=issuesCreated/);
  await expect(page).not.toHaveURL(/metrics=/);

  await page.goBack();
  await page.reload();
  await expect(page.getByTestId('metric-multiselect').getByRole('button').first()).toBeVisible();
});

test('official contributions and commits share one grouped chart, individually and never added (EN)', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(
    `/byetevinn/?area=activity&granularity=day&${AB}&lang=en&metrics=officialContributions,commitsObserved`,
  );
  await expect(page.getByRole('radio', { name: 'Grouped' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect(page.getByTestId('comparison-chart')).toHaveCount(1);
  await expect(page.getByText(/Nothing is added up/).first()).toBeVisible();
  await expect(page.getByText(/never added to observed events/)).toHaveCount(0);
  await expect(page.getByRole('radio', { name: 'Separate' })).toHaveAttribute(
    'aria-checked',
    'false',
  );
});

test('separate draws one chart per metric, even with A/B (PT-BR)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(
    `/byetevinn/?area=activity&granularity=day&${AB}&lang=pt-BR&metrics=commitsObserved,linesAdded&cmode=separate`,
  );
  await expect(page.getByTestId('comparison-chart')).toHaveCount(2);
  await expect(page.getByText(/Separadas: um gráfico por métrica/)).toBeVisible();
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
        const chip = page.getByTestId('metric-multiselect').getByRole('button').first();
        const box = (await chip.boundingBox())!;
        expect(box.height, 'touch target').toBeGreaterThanOrEqual(43);
      }
    }
    await ctx.close();
  });
}

test('grouped without A/B: individual series in one chart, each metric with its own totals (B13)', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(
    '/byetevinn/?area=activity&lang=en&metrics=commitsObserved,prsCreated,reviewsSubmitted',
  );
  await expect(page.getByTestId('comparison-chart')).toHaveCount(1);
  await expect(page.getByRole('region', { name: /Counts of work and activity/ })).toBeVisible();
  await expect(page.locator('[data-legend]')).toHaveCount(3);
  for (const m of ['Commits', 'PRs created', 'Reviews'])
    await expect(
      page.getByLabel(`Totals and highlights for the selected periods: ${m}`),
    ).toBeVisible();
  await expect(page.getByText(/Selected events/)).toHaveCount(0);
});
