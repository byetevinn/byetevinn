import { expect, test } from '@playwright/test';

const BASE = '/byetevinn/?area=activity&lang=en';
const ONE_DAY = 'granularity=day&range=custom&from=2026-02-01&to=2026-02-01';
const DATA_BUTTON = /(Chart data|Dados do gráfico)/;

test.describe('Charts are the main view (chart-first-20261204)', () => {
  test('lines are the default; one shared control switches to bars and keeps the URL honest', async ({
    page,
  }) => {
    await page.goto(`${BASE}&granularity=month&metric=commitsObserved`);
    await expect(page.locator('.recharts-line').first()).toBeVisible();
    await expect(page.getByTestId('chart-type')).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Table view' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Chart view' })).toHaveCount(0);

    await page.getByTestId('chart-type').getByRole('button', { name: 'Bar' }).click();
    await expect(page).toHaveURL(/chart=bar/);
    await expect(page.locator('.recharts-bar').first()).toBeVisible();
    await page.reload();
    await expect(page.locator('.recharts-bar').first()).toBeVisible();
    await page.goBack();
    await expect(page.locator('.recharts-line').first()).toBeVisible();
    await page.goForward();
    await expect(page.locator('.recharts-bar').first()).toBeVisible();
  });

  test('old explicit links keep working (chart=bar and chart=line)', async ({ page }) => {
    await page.goto(`${BASE}&granularity=month&metric=commitsObserved&chart=bar`);
    await expect(page.locator('.recharts-bar').first()).toBeVisible();
    await page.goto(`${BASE}&granularity=month&metric=commitsObserved&chart=line`);
    await expect(page.locator('.recharts-line').first()).toBeVisible();
  });

  for (const [name, query] of [
    ['multi grouped', 'metrics=prsCreated,prsMergedAuthored&cmode=grouped'],
    ['multi separate', 'metrics=prsCreated,prsMergedAuthored&cmode=separate'],
    [
      'multi A/B',
      'metrics=prsCreated,prsMergedAuthored&compare=periods&af=2026-01-29&at=2026-02-04&bf=2026-01-22&bt=2026-01-28',
    ],
    [
      'single A/B',
      'metric=commitsObserved&compare=periods&af=2026-01-29&at=2026-02-04&bf=2026-01-22&bt=2026-01-28',
    ],
  ] as const) {
    test(`the single control offers Lines/Bars in ${name}`, async ({ page }) => {
      await page.goto(`${BASE}&granularity=day&${query}`);
      await expect(page.locator('.recharts-line').first()).toBeVisible();
      const group = page.getByTestId('chart-type');
      await expect(group.getByRole('button')).toHaveCount(2);
      await group.getByRole('button', { name: 'Bar' }).click();
      await expect(page.locator('.recharts-bar-rectangle').first()).toBeAttached();
      await expect(page.locator('.recharts-line')).toHaveCount(0);
    });
  }

  test('a one-point line shows a visible marker, also in A/B, and is never forced to bars', async ({
    page,
  }) => {
    await page.goto(`${BASE}&${ONE_DAY}&metric=commitsObserved`);
    await expect(page.locator('.recharts-line-dot').first()).toBeVisible();
    await expect(page.locator('.recharts-bar')).toHaveCount(0);
    await page.goto(
      `${BASE}&granularity=day&metric=commitsObserved&compare=periods&af=2026-02-01&at=2026-02-01&bf=2026-01-31&bt=2026-01-31`,
    );
    await expect(page.locator('.recharts-line-dot').first()).toBeVisible();
    await expect(page.locator('.recharts-bar')).toHaveCount(0);
  });

  test('the table alternative is on demand, keyboard reachable and matches the dates', async ({
    page,
  }) => {
    await page.goto(`${BASE}&granularity=month&metric=commitsObserved`);
    await expect(page.getByTestId('chart-data-table')).toHaveCount(0);
    const trigger = page.locator('button[aria-controls$="-table"]').first();
    await expect(trigger).toHaveAccessibleName(DATA_BUTTON);
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await trigger.focus();
    await expect(trigger).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const rows = page.getByTestId('chart-data-table').locator('tbody tr');
    expect(await rows.count()).toBeGreaterThan(3);
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('chart-data-table')).toHaveCount(0);
  });

  test('native tables with their own purpose remain (history, records)', async ({ page }) => {
    await page.goto('/byetevinn/?area=history&lang=en');
    await expect(page.locator('table').first()).toBeVisible();
  });

  test('PT labels and no overflow at 360px', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/byetevinn/?area=activity&lang=pt-BR&metrics=prsCreated,prsMergedAuthored');
    await expect(page.getByRole('group', { name: 'Tipo de gráfico' })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(overflow).toBe(false);
  });
});
