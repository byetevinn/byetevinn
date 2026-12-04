import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

const SHOT_DIR = process.env['PREVIEW_SCREENSHOT_DIR'];

test.describe('Dashboard smoke & responsive visual check', () => {
  test('renders overview, switches tabs, themes, languages, and has no horizontal overflow', async ({
    page,
  }) => {
    if (SHOT_DIR) mkdirSync(SHOT_DIR, { recursive: true });

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'byetevinn' })).toBeVisible();
    await expect(page.getByText('Synthetic preview mode')).toBeVisible();
    // bidirectional links: the dashboard points back to the profile README
    await expect(page.getByRole('link', { name: 'GitHub profile README' })).toHaveAttribute(
      'href',
      /github\.com\/byetevinn\/byetevinn/,
    );

    for (const width of [1440, 1024, 768, 390, 360]) {
      await page.setViewportSize({ width, height: 844 });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(overflow, `overflow at ${width}px`).toBe(false);
    }

    await page.setViewportSize({ width: 1440, height: 900 });
    if (SHOT_DIR)
      await page.screenshot({ path: join(SHOT_DIR, 'overview-dark-en.png'), fullPage: true });

    const nav = page.getByRole('navigation', { name: 'Primary navigation' });
    await nav.getByRole('button', { name: 'Activity' }).click();
    await expect(page).toHaveURL(/area=activity/);
    if (SHOT_DIR)
      await page.screenshot({ path: join(SHOT_DIR, 'activity-dark-en.png'), fullPage: true });

    await nav.getByRole('button', { name: 'History' }).click();
    await expect(page).toHaveURL(/area=history/);

    await nav.getByRole('button', { name: 'Code' }).click();
    await expect(page).toHaveURL(/area=code/);

    await nav.getByRole('button', { name: 'Languages' }).click();
    await expect(page).toHaveURL(/area=languages/);

    await nav.getByRole('button', { name: 'Methodology' }).click();
    await expect(page).toHaveURL(/area=methodology/);

    await page.getByRole('button', { name: /Language:/ }).click();
    await page.getByRole('option', { name: /Português/ }).click();
    await expect(page).toHaveURL(/lang=pt-BR/);
    await expect(
      page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', {
        name: 'Histórico',
      }),
    ).toBeVisible();

    // Switch theme directly to light and test mobile menu (6/6 areas accessible)
    await page.getByRole('radio', { name: 'Claro' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.setViewportSize({ width: 390, height: 844 });
    const menuBtn = page.getByRole('button', { name: /Abrir menu/ });
    await menuBtn.click();
    const mobileNav = page.getByRole('navigation', { name: 'Navegação principal' });
    await expect(mobileNav.getByRole('button')).toHaveCount(6);
    await mobileNav.getByRole('button', { name: 'Visão geral' }).click();
    await expect(page).not.toHaveURL(/area=/);
    await expect(menuBtn).toHaveAttribute('aria-expanded', 'false');
    if (SHOT_DIR)
      await page.screenshot({
        path: join(SHOT_DIR, 'overview-light-ptbr-mobile.png'),
        fullPage: true,
      });
  });
});
