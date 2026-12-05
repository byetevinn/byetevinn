import { expect, test } from '@playwright/test';

test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

/** #26 chart-first: the on-demand tabular alternative works by touch and stays within the viewport. */
test('the chart data table opens and closes by a real tap and fits a phone screen', async ({
  page,
}) => {
  await page.goto('/byetevinn/?area=activity&lang=en&granularity=month&metric=commitsObserved');
  const trigger = page.locator('button[aria-controls$="-table"]').first();
  // On coarse-pointer (touch) devices the trigger is visible, discreet and tappable (>= 44px target).
  await expect(trigger).toBeVisible();
  const box = await trigger.boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(44);
  await expect(trigger).toHaveAccessibleName(/(Chart data|Dados do gráfico)/);
  await trigger.tap();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  const table = page.getByTestId('chart-data-table');
  expect(await table.locator('tbody tr').count()).toBeGreaterThan(3);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    ),
  ).toBe(false);
  await trigger.tap();
  await expect(table).toHaveCount(0);
});
