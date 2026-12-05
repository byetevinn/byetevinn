import { expect, test } from '@playwright/test';

/** #26/#28: the 7-day preset is offered by the Activity range picker (same shared picker as the other areas). */
for (const [lang, p7, apply] of [
  ['en', 'Last 7 days', 'Apply'],
  ['pt-BR', 'Últimos 7 dias', 'Aplicar'],
] as const) {
  test(`Activity range picker offers and applies the 7-day preset (${lang})`, async ({ page }) => {
    await page.goto(`/byetevinn/?area=activity&lang=${lang}`);
    await page.locator('button[aria-haspopup=dialog]').first().click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: p7 }).click();
    await dialog.getByRole('button', { name: apply }).click();
    await expect(dialog).toBeHidden();
    const url = new URL(page.url());
    const from = url.searchParams.get('from');
    const to = url.searchParams.get('to');
    expect(from && to, 'range persisted in the URL').toBeTruthy();
    const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000;
    expect(days).toBe(6);
  });
}
