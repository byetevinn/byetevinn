import { expect, test } from '@playwright/test';

const URL_ = '/byetevinn/?area=overview&lang=en';

test.describe('Tech glass KPI cards (tech-glass-20261204)', () => {
  test('cards stay non-interactive, keep their size and carry the catalog tint', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(URL_);
    const cards = page.locator('article.ui-kpi');
    await expect(cards).toHaveCount(8);
    const first = cards.first();
    expect(await first.evaluate((e) => getComputedStyle(e).cursor)).not.toBe('pointer');
    expect(await first.getAttribute('tabindex')).toBeNull();
    expect(await first.getAttribute('role')).toBeNull();
    const h = await first.evaluate((e) => e.getBoundingClientRect().height);
    expect(h).toBeGreaterThanOrEqual(124);
    expect(h).toBeLessThanOrEqual(136);
    const tint = await first.evaluate((e) => e.style.getPropertyValue('--kpi-tint'));
    expect(tint).toMatch(/^#[0-9a-f]{6}$/i);
  });

  test('the reflection follows the mouse through custom properties only', async ({ page }) => {
    await page.goto(URL_);
    const card = page.locator('article.ui-kpi').nth(1);
    const box = (await card.boundingBox())!;
    await page.mouse.move(box.x + 40, box.y + 30);
    await page.mouse.move(box.x + 120, box.y + 50);
    const mx = await card.evaluate((e) => parseFloat(e.style.getPropertyValue('--mx')));
    expect(Math.abs(mx - 120)).toBeLessThan(2);
    const my = await card.evaluate((e) => parseFloat(e.style.getPropertyValue('--my')));
    expect(Math.abs(my - 50)).toBeLessThan(2);
  });

  test('reduced motion removes the reflection; forced colors fall back to solid', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(URL_);
    const card = page.locator('article.ui-kpi').first();
    expect(await card.evaluate((e) => getComputedStyle(e, '::after').display)).toBe('none');
    await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'no-preference' });
    expect(await card.evaluate((e) => getComputedStyle(e, '::before').display)).toBe('none');
    expect(await card.evaluate((e) => getComputedStyle(e).backdropFilter)).toBe('none');
  });

  test('values and states are unchanged by the glass: zero stays 0, no extra badge', async ({
    page,
  }) => {
    await page.goto(URL_);
    await expect(page.locator('article.ui-kpi p[data-final="0"]')).toHaveCount(1);
  });
});
