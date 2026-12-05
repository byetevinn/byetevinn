import { expect, test, type Page } from '@playwright/test';

async function pickLast90(page: Page): Promise<void> {
  await page.getByRole('button', { name: /(Period|Range):/i }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: /Last 90 days/i }).click();
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await expect(dialog).toBeHidden();
}

/** #27: the local period filter really governs History and Code (cards, charts, scope), not only their layout. */
for (const area of ['code', 'history']) {
  test(`${area}: a 90-day filter changes the shown content and scope`, async ({ page }) => {
    await page.goto(`/byetevinn/?area=${area}&lang=en`);
    const before = await page.locator('main').innerText();
    await pickLast90(page);
    const after = await page.locator('main').innerText();
    expect(after).not.toBe(before);
    if (area === 'code') {
      await expect(page.getByTestId('period-chart-scope')).toContainText(/Weekly|Daily/);
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      ),
    ).toBe(false);
  });
}
