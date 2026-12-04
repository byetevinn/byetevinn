import { expect, test } from '@playwright/test';

const AB = 'compare=periods&af=2026-01-29&at=2026-02-04&bf=2026-01-22&bt=2026-01-28';

for (const [lang, t] of [
  ['en', { table: 'Table view', chart: 'Chart view', title: 'Comparison chart A/B' }],
  ['pt-BR', { table: 'Tabela', chart: 'Gráfico', title: 'Gráfico de comparação A/B' }],
] as const) {
  test(`A/B chart aligns by relative position with real dates in the table (${lang})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/byetevinn/?area=activity&granularity=month&${AB}&lang=${lang}`);
    const chart = page.getByTestId('comparison-chart');
    await expect(chart).toBeVisible();
    await expect(chart).toHaveAttribute('aria-label', new RegExp(`^${t.title}`));
    // Two series (A solid, B dashed/translucent) are drawn even though the chart granularity is monthly.
    await expect(chart.locator('.recharts-bar').first()).toBeVisible();
    await expect(chart.locator('.recharts-legend-item')).toHaveCount(2);

    await chart.getByRole('button', { name: new RegExp(t.table, 'i') }).click();
    const rows = chart.locator('tbody tr');
    await expect(rows).toHaveCount(7);
    const first = (await rows.first().innerText()).replace(/\s+/g, ' ');
    expect(first).toContain('2026-01-29');
    expect(first).toContain('2026-01-22');
    const last = (await rows.last().innerText()).replace(/\s+/g, ' ');
    expect(last).toContain('2026-02-04');
    expect(last).toContain('2026-01-28');
  });
}

test('summary shows totals, delta and daily average for equal-length periods', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/byetevinn/?area=activity&granularity=day&${AB}&lang=en`);
  const panel = page.getByRole('region', { name: 'Comparison between two periods' });
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('Daily average');
  await expect(panel).toContainText('Δ (A − B)');
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(overflow).toBe(false);
});

test('different durations keep real totals with an explicit warning', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(
    '/byetevinn/?area=activity&granularity=day&compare=periods&af=2026-01-29&at=2026-02-04&bf=2026-01-23&bt=2026-01-28&lang=en',
  );
  const panel = page.getByRole('region', { name: 'Comparison between two periods' });
  await expect(panel).toContainText('7 and 6 days');
});
