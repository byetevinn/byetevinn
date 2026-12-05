import { expect, test } from '@playwright/test';

test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

/** #26 chart-first: the on-demand tabular alternative works by touch and stays within the viewport. */
test('the chart data table opens and closes by assistive-touch activation and fits a phone screen', async ({
  page,
}) => {
  await page.goto('/byetevinn/?area=activity&lang=en&granularity=month&metric=commitsObserved');
  const trigger = page.locator('button[aria-controls$="-table"]').first();
  // By design the trigger is screen-reader-only until focused (no visual toggle). Touch screen readers
  // (TalkBack/VoiceOver) reach it by swipe and activate it with a synthetic click, reproduced here.
  await expect(trigger).toHaveAccessibleName(/(Chart data|Dados do gráfico)/);
  await trigger.dispatchEvent('click');
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  const table = page.getByTestId('chart-data-table');
  expect(await table.locator('tbody tr').count()).toBeGreaterThan(3);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    ),
  ).toBe(false);
  await trigger.dispatchEvent('click');
  await expect(table).toHaveCount(0);
});
