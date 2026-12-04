import { expect, test, type Page, type Route } from '@playwright/test';

const BASE = 'http://127.0.0.1:4173/byetevinn/';
const CHUNK = '**/assets/fixtures-*.js';

const shellRects = (page: Page) =>
  page.evaluate(() => {
    const r = (s: string) => {
      const b = document.querySelector(s)!.getBoundingClientRect();
      return { x: b.x, y: b.y, w: b.width, h: b.height };
    };
    return { header: r('header'), nav: r('header nav'), main: r('main'), footer: r('footer') };
  });

/** Holds the (synthetic) dataset chunk until `release()` so the loading state is deterministic. */
async function holdDataset(page: Page) {
  let release!: () => void;
  const gate = new Promise<void>((res) => (release = res));
  let pending: Route | undefined;
  await page.route(CHUNK, async (route) => {
    pending = route;
    await gate;
    await route.continue();
  });
  return { release: () => release(), isHeld: () => pending !== undefined };
}

test.describe('Loading, success and failure states (#131)', () => {
  test('skeleton keeps the shell stable, focus survives and nothing shifts when data arrives', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(() => {
      (window as unknown as { __cls: number[] }).__cls = [];
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as unknown as {
          value: number;
          hadRecentInput: boolean;
        }[])
          if (!e.hadRecentInput) (window as unknown as { __cls: number[] }).__cls.push(e.value);
      }).observe({ type: 'layout-shift', buffered: true });
    });
    const hold = await holdDataset(page);
    await page.goto(`${BASE}?area=overview&lang=en`);
    await expect.poll(() => hold.isHeld()).toBe(true);

    // Loading: skeleton + status banner, real shell already present.
    await expect(page.getByRole('main')).toBeVisible();
    await expect(page.locator('main [aria-hidden=true].space-y-6')).toBeVisible();
    await expect(page.locator('article')).toHaveCount(0);
    const loading = await shellRects(page);
    const skeleton = await page.locator('main [aria-hidden=true].space-y-6').boundingBox();
    expect(skeleton!.height).toBeGreaterThan(300); // reserved card + chart space

    // Keyboard focus placed during loading must survive the data arriving.
    const lang = page.getByRole('button', { name: /^Language:/ });
    await lang.focus();
    await expect(lang).toBeFocused();

    hold.release();
    await expect(page.locator('article').first()).toBeVisible();
    await expect(page.locator('main [aria-hidden=true].space-y-6')).toHaveCount(0);
    await expect(lang).toBeFocused();

    const loaded = await shellRects(page);
    for (const k of ['header', 'nav', 'footer'] as const) {
      expect(Math.abs(loaded[k].x - loading[k].x), `${k}.x`).toBeLessThanOrEqual(1);
      expect(Math.abs(loaded[k].w - loading[k].w), `${k}.w`).toBeLessThanOrEqual(1);
    }
    expect(Math.abs(loaded.header.h - loading.header.h)).toBeLessThanOrEqual(1);
    expect(Math.abs(loaded.header.y - loading.header.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(loaded.main.x - loading.main.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(loaded.main.w - loading.main.w)).toBeLessThanOrEqual(1);

    // No unexpected layout shift from the sticky header/navigation chrome.
    const cls = await page.evaluate(() => (window as unknown as { __cls: number[] }).__cls);
    expect(cls.reduce((a, b) => a + b, 0)).toBeLessThan(0.1);
  });

  test('reduced motion: skeleton and loading banner do not animate', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const hold = await holdDataset(page);
    await page.goto(`${BASE}?area=overview&lang=pt-BR`);
    await expect.poll(() => hold.isHeld()).toBe(true);
    const ms = await page.evaluate(() => {
      const els = [...document.querySelectorAll('main *')];
      return Math.max(
        0,
        ...els.flatMap((e) => {
          const cs = getComputedStyle(e);
          return [cs.animationDuration, cs.transitionDuration]
            .flatMap((v) => v.split(','))
            .map((v) => (v.trim().endsWith('ms') ? parseFloat(v) : parseFloat(v) * 1000));
        }),
      );
    });
    expect(ms).toBeLessThanOrEqual(0.02);
    hold.release();
    await expect(page.locator('article').first()).toBeVisible();
  });

  test('failure keeps the shell, removes the skeleton and shows an actionable state', async ({
    page,
  }) => {
    await page.route(CHUNK, (route) => route.abort());
    await page.goto(`${BASE}?area=overview&lang=en`);
    await expect(page.getByRole('main')).toBeVisible();
    await expect(page.locator('main [aria-hidden=true].space-y-6')).toHaveCount(0, {
      timeout: 15_000,
    });
    await expect(page.locator('article')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Refresh/ })).toBeEnabled();
    await expect(page.getByRole('navigation', { name: 'Primary navigation' })).toBeVisible();
  });
});
