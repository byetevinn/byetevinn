import { expect, test } from '@playwright/test';

/** Zero observed is a point on y=0; a real gap (suppressed) is a hole. Never the other way round. */
test('monthly commits: zero is drawn at y=0, suppressed stays a gap (large synthetic dataset)', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(
    '/byetevinn/?area=overview&scenario=large&lang=en&ovp=custom:2022-01-01..2024-12-31',
  );
  const section = page.locator('section[aria-label^="Commits"]').first();
  await section.scrollIntoViewIfNeeded();
  await expect(section.locator('.recharts-line-dot').first()).toBeVisible();

  const geo = await section.evaluate((el) => {
    const zeroTick = [...el.querySelectorAll('.recharts-yAxis .recharts-cartesian-axis-tick text')]
      .filter((t) => t.textContent === '0')
      .map((t) => Number(t.getAttribute('y')));
    const dots = [...el.querySelectorAll('.recharts-line-dot')].map((d) =>
      Number(d.getAttribute('cy')),
    );
    return { zeroTick: zeroTick[0], max: Math.max(...dots), count: dots.length };
  });
  expect(geo.zeroTick).toBeDefined();
  // The y axis includes 0 and at least one zero month sits exactly on it.
  expect(geo.max).toBeCloseTo(geo.zeroTick!, 0);

  const dataBtn = section.getByRole('button', { name: /(Chart data|Dados do gráfico)/ });
  await dataBtn.focus();
  await page.keyboard.press('Enter');
  const rows = section.locator('tbody tr');
  const total = await rows.count();
  const zeros = await rows.filter({ hasText: /\d{4}-\d{2}\s*0\s*Zero observed/ }).count();
  const gaps = await rows.filter({ hasText: 'Suppressed' }).count();
  expect(zeros).toBeGreaterThan(0);
  expect(gaps).toBe(1);
  // one dot per numeric row (zeros included), none for the suppressed month
  expect(geo.count).toBe(total - gaps);
});
