import { expect, test } from '@playwright/test';

test.describe('Unified DateRangePicker', () => {
  test('opens 2-month popover on desktop, switches tabs (Days/Months/Years), applies and cancels cleanly', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/byetevinn/?area=overview');

    const trigger = page.getByRole('button', { name: /Period:/i });
    await expect(trigger).toBeVisible();
    await trigger.click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('.rdp-month')).toHaveCount(2);

    // Switch to Months tab, select a month, and Cancel -> should not change URL
    await dialog.getByRole('radio', { name: 'Months' }).click();
    await expect(dialog.getByRole('button', { name: /Jan/i }).first()).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
    await expect(page).not.toHaveURL(/ovp=month:/);

    // Reopen, switch to Years tab, pick 2025, Apply -> URL updates
    await trigger.click();
    const dialog2 = page.getByRole('dialog');
    await dialog2.getByRole('radio', { name: 'Years' }).click();
    await dialog2.getByRole('button', { name: '2025' }).click();
    await dialog2.getByRole('button', { name: 'Apply' }).click();
    await expect(dialog2).toBeHidden();
    await expect(page).toHaveURL(/ovp=year(%3A|:)2025/);

    // Escape closes popover and returns focus to trigger
    await trigger.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(trigger).toBeFocused();
  });

  test('renders 1-month calendar on mobile 390px without horizontal overflow', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/byetevinn/?area=activity');

    const trigger = page.getByRole('button', { name: /Range:/i });
    await expect(trigger).toBeVisible();
    await trigger.click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('.rdp-month')).toHaveCount(1);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(overflow).toBe(false);

    // Choose 365d preset and Apply
    await dialog.getByRole('button', { name: 'Last 365 days' }).click();
    await dialog.getByRole('button', { name: 'Apply' }).click();
    await expect(page).toHaveURL(/range=365d/);
  });
});
