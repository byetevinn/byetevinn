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

test.describe('DateRangePicker theme & placement (#132)', () => {
  test('range colors come from project tokens (not DayPicker defaults) in both themes', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const theme of ['light', 'dark']) {
      await page.goto(`/byetevinn/?area=overview&theme=${theme}`);
      await page.locator('button[aria-haspopup=dialog]').first().click();
      const dialog = page.getByRole('dialog');
      await expect(dialog.locator('.rdp-range_start')).toBeVisible();
      const c = await page.evaluate(() => {
        const btn = document.querySelector('.rdp-range_start .rdp-day_button')!;
        const mid = document.querySelector('.rdp-range_middle')!;
        const root = getComputedStyle(document.documentElement);
        return {
          bg: getComputedStyle(btn).backgroundColor,
          accent: root.getPropertyValue('--accent').trim(),
          midBg: getComputedStyle(mid).backgroundColor,
        };
      });
      expect(c.bg).not.toBe('rgb(0, 0, 255)');
      expect(c.midBg).not.toBe('rgb(240, 240, 255)');
      const hover = dialog.locator('.rdp-day_button:not([disabled])').first();
      await hover.hover();
      const hc = await hover.evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(hc).not.toBe('rgb(255, 255, 255)');
    }
  });

  test('popover stays inside the viewport with Apply visible at corners', async ({ page }) => {
    for (const [w, h] of [
      [1440, 900],
      [390, 844],
      [1024, 600],
    ] as const) {
      await page.setViewportSize({ width: w, height: h });
      await page.goto('/byetevinn/?area=activity&compare=periods');
      const triggers = page.locator('button[aria-haspopup=dialog]');
      for (let i = 0; i < (await triggers.count()); i++) {
        await triggers.nth(i).scrollIntoViewIfNeeded();
        await triggers.nth(i).click();
        const dialog = page.getByRole('dialog');
        await expect(dialog).toBeVisible();
        const box = (await dialog.boundingBox())!;
        const apply = (await dialog.getByRole('button', { name: /Apply/ }).boundingBox())!;
        expect(box.x, `x ${w}`).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width, `right ${w}`).toBeLessThanOrEqual(w);
        expect(box.y, `top ${w}`).toBeGreaterThanOrEqual(0);
        expect(box.y + box.height, `bottom ${w}`).toBeLessThanOrEqual(h);
        expect(apply.y + apply.height).toBeLessThanOrEqual(h);
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
      }
    }
  });
});
