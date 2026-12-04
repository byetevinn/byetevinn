import { expect, test } from '@playwright/test';

const AREAS = ['overview', 'activity', 'history', 'code', 'languages', 'methodology'] as const;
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

for (const [lang, word] of [
  ['en', 'Help'],
  ['pt-BR', 'Ajuda'],
] as const) {
  test(`every area has discreet contextual help with a name (${lang})`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    for (const area of AREAS) {
      await page.goto(`/byetevinn/?area=${area}&lang=${lang}`);
      await expect(page.locator('main, article').first()).toBeVisible();
      const helps = page.getByRole('button', { name: new RegExp(`^${word}: `) });
      await expect(helps.first(), area).toBeVisible();
      const n = await helps.count();
      expect(n, area).toBeGreaterThanOrEqual(1);
      expect(n, `${area} stays discreet`).toBeLessThanOrEqual(8);
    }
  });
}

test('keyboard: focus shows the tooltip, Enter opens the popover, Escape restores focus', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/byetevinn/?area=activity&lang=en&compare=last7');
  const help = page.getByRole('button', { name: 'Help: Comparing A and B' });
  await help.focus();
  await expect(page.getByRole('tooltip')).toContainText('A is compared with B');
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Comparing A and B' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Totals are real');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(help).toBeFocused();
});

test('the help icon does not change the control name and does not toggle the control', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/byetevinn/?area=activity&lang=en');
  await page.getByRole('button', { name: 'Help: Granularity' }).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Granularity' })).toBeVisible();
  await page.mouse.click(5, 5);
  await expect(page.getByRole('dialog')).toBeHidden();
});

test.describe('touch', () => {
  test.use({ hasTouch: true, viewport: { width: 360, height: 640 } });
  test('tap opens the popover inside the viewport; tapping outside closes it', async ({ page }) => {
    await page.goto('/byetevinn/?area=activity&lang=pt-BR');
    const help = page.getByRole('button', { name: 'Ajuda: Séries agrupadas e separadas' });
    await page.getByRole('button', { name: /Ajuda: Granularidade/ }).tap();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    const box = (await dialog.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(360);
    expect(box.y + box.height).toBeLessThanOrEqual(640);
    await page.getByRole('button', { name: 'Fechar ajuda' }).tap();
    await expect(dialog).toBeHidden();
    await expect(help).toHaveCount(0); // grouped/separate control only exists with 2+ metrics
  });
});

for (const theme of ['light', 'dark'] as const) {
  test(`popover stays inside 8 viewports, reduced motion, ${theme}`, async ({ browser }) => {
    const ctx = await browser.newContext({ colorScheme: theme, reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    for (const [w, h] of VIEWPORTS) {
      await page.setViewportSize({ width: w, height: h });
      await page.goto('/byetevinn/?area=activity&lang=en&metrics=commitsObserved,prsCreated');
      const help = page.getByRole('button', { name: 'Help: Grouped and separate series' });
      await help.scrollIntoViewIfNeeded();
      await help.click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      const b = (await dialog.boundingBox())!;
      expect(b.x, `${w}`).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width, `${w}`).toBeLessThanOrEqual(w);
      expect(b.y, `${w}`).toBeGreaterThanOrEqual(0);
      expect(b.y + b.height, `${w}`).toBeLessThanOrEqual(h);
      const ms = await dialog.evaluate((el) => {
        const cs = getComputedStyle(el);
        return parseFloat(cs.animationDuration) + parseFloat(cs.transitionDuration);
      });
      expect(ms).toBeLessThanOrEqual(0.02);
      await page.keyboard.press('Escape');
    }
    await ctx.close();
  });
}
