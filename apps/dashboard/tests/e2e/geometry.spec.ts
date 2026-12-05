import { chromium, expect, test } from '@playwright/test';

const AREAS = ['overview', 'activity', 'history', 'code', 'languages', 'methodology'] as const;
const VIEWPORTS = [360, 390, 768, 1024, 1280, 1440, 1920, 2560] as const;
const BASE = 'http://127.0.0.1:4173/byetevinn/';

test.describe('Computed layout geometry, scrollbar stability & interaction cursors (B3, G)', () => {
  test('header, nav, main and footer stay aligned <= 1px across all 6 areas with classic scrollbars', async () => {
    const browser = await chromium.launch({
      ignoreDefaultArgs: ['--hide-scrollbars'],
      args: ['--disable-features=OverlayScrollbar'],
    });
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      const rects: Record<
        string,
        { headerLeft: number; mainLeft: number; mainWidth: number; footerLeft: number }
      > = {};

      for (const area of AREAS) {
        await page.goto(`${BASE}?area=${area}&lang=en`);
        await expect(page.getByRole('main')).toBeVisible();
        const m = await page.evaluate(() => {
          const h = document.querySelector('header .ui-container')!.getBoundingClientRect();
          const main = document.querySelector('main.ui-container')!.getBoundingClientRect();
          const f = document.querySelector('footer .ui-container')!.getBoundingClientRect();
          return {
            headerLeft: h.left,
            mainLeft: main.left,
            mainWidth: main.width,
            footerLeft: f.left,
          };
        });
        expect(Math.abs(m.headerLeft - m.mainLeft)).toBeLessThanOrEqual(1);
        expect(Math.abs(m.footerLeft - m.mainLeft)).toBeLessThanOrEqual(1);
        rects[area] = m;
      }

      const base = rects['overview']!;
      for (const area of AREAS) {
        expect(
          Math.abs(rects[area]!.mainLeft - base.mainLeft),
          `${area} mainLeft`,
        ).toBeLessThanOrEqual(1);
        expect(
          Math.abs(rects[area]!.mainWidth - base.mainWidth),
          `${area} mainWidth`,
        ).toBeLessThanOrEqual(1);
      }

      // Check all 8 viewports for zero horizontal overflow & aligned container
      for (const width of VIEWPORTS) {
        await page.setViewportSize({ width, height: 900 });
        const check = await page.evaluate(() => ({
          overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
          hLeft: document.querySelector('header .ui-container')!.getBoundingClientRect().left,
          mLeft: document.querySelector('main.ui-container')!.getBoundingClientRect().left,
        }));
        expect(check.overflow, `overflow at ${width}`).toBe(false);
        expect(Math.abs(check.hLeft - check.mLeft), `align at ${width}`).toBeLessThanOrEqual(1);
      }
    } finally {
      await browser.close();
    }
  });

  test('language toggle keeps header height and control widths identical <= 1px without remounting main', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/?area=overview&lang=en');
    await expect(page.getByRole('main')).toBeVisible();

    await page.evaluate(() => {
      document.querySelector('main')?.setAttribute('data-marker', 'alive');
    });

    const measure = () =>
      page.evaluate(() => {
        const header = document.querySelector('header')!.getBoundingClientRect();
        const langBtn = document
          .querySelector('button[aria-haspopup="listbox"]')!
          .getBoundingClientRect();
        const refreshBtn = document
          .querySelector('header button[aria-busy]')!
          .getBoundingClientRect();
        return {
          headerH: header.height,
          langW: langBtn.width,
          langH: langBtn.height,
          langX: langBtn.left,
          refreshW: refreshBtn.width,
          marker: document.querySelector('main')?.getAttribute('data-marker'),
        };
      });

    const en = await measure();
    await page.getByRole('button', { name: /Language:/ }).click();
    await page.getByRole('option', { name: /Português/ }).click();
    await expect(page).toHaveURL(/lang=pt-BR/);

    const pt = await measure();
    expect(pt.marker).toBe('alive');
    expect(Math.abs(pt.headerH - en.headerH)).toBeLessThanOrEqual(1);
    expect(Math.abs(pt.langW - en.langW)).toBeLessThanOrEqual(1);
    expect(Math.abs(pt.langH - en.langH)).toBeLessThanOrEqual(1);
    expect(Math.abs(pt.langX - en.langX)).toBeLessThanOrEqual(1);
    expect(Math.abs(pt.refreshW - en.refreshW)).toBeLessThanOrEqual(1);
  });

  test('all enabled interactive controls have computed cursor: pointer and >= 24px target height', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const area of AREAS) {
      await page.goto(`/?area=${area}&lang=pt-BR`);
      await expect(page.getByRole('main')).toBeVisible();
      const bad = await page.evaluate(() => {
        const els = [
          ...document.querySelectorAll<HTMLElement>(
            'button:not(:disabled), a[href]:not(.sr-only), select:not(:disabled)',
          ),
        ].filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        });
        return els
          .map((el) => {
            const cs = getComputedStyle(el);
            const r = el.getBoundingClientRect();
            return {
              tag: el.tagName,
              text: (el.textContent ?? '').trim().slice(0, 24),
              cursor: cs.cursor,
              h: r.height,
            };
          })
          .filter((x) => x.cursor !== 'pointer' || x.h < 24);
      });
      expect(bad, `bad controls in ${area}`).toEqual([]);
    }
  });

  test('header paints full-bleed across classic gutters without clipping dropdowns and fits cleanly at 360px', async () => {
    const browser = await chromium.launch({
      ignoreDefaultArgs: ['--hide-scrollbars'],
      args: ['--disable-features=OverlayScrollbar'],
    });
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      await page.goto(`${BASE}?area=overview&lang=pt-BR`);
      await expect(page.getByRole('main')).toBeVisible();
      // Wait for the data-driven content so the page is scrollable (gutter/clientWidth are stable).
      await expect(page.locator('article').first()).toBeVisible();
      await page.waitForFunction(() => document.documentElement.scrollHeight > window.innerHeight);

      const headerMetrics = await page.evaluate(() => {
        const h = document.querySelector('header')!;
        const r = h.getBoundingClientRect();
        const cs = getComputedStyle(h);
        const rootCs = getComputedStyle(document.documentElement);
        return {
          left: r.left,
          right: r.right,
          clientWidth: document.documentElement.clientWidth,
          overflow: cs.overflow,
          colorScheme: rootCs.colorScheme,
          scrollPaddingTop: parseFloat(rootCs.scrollPaddingTop || '0'),
          height: r.height,
        };
      });
      expect(headerMetrics.left).toBe(0);
      expect(Math.abs(headerMetrics.right - headerMetrics.clientWidth)).toBeLessThanOrEqual(1);
      expect(headerMetrics.overflow).not.toBe('hidden');
      expect(headerMetrics.scrollPaddingTop).toBeGreaterThanOrEqual(headerMetrics.height - 2);

      // MetricCard hierarchy: title >= 14px, icon >= 20px, value >= 30px, height >= 124px
      const cardMetrics = await page.evaluate(() => {
        const card = document.querySelector('article')!;
        const title = card.querySelector('h3')!;
        const icon = card.querySelector('svg')!;
        const val = card.querySelector('p')!;
        return {
          height: card.getBoundingClientRect().height,
          titleSize: parseFloat(getComputedStyle(title).fontSize),
          iconWidth: icon.getBoundingClientRect().width,
          valueSize: parseFloat(getComputedStyle(val).fontSize),
        };
      });
      expect(cardMetrics.height).toBeGreaterThanOrEqual(124);
      expect(cardMetrics.titleSize).toBeGreaterThanOrEqual(14);
      expect(cardMetrics.iconWidth).toBeGreaterThanOrEqual(20);
      expect(cardMetrics.valueSize).toBeGreaterThanOrEqual(30);

      // Dark mode chart hover cursor is never #ccc white band
      await page.getByRole('radio', { name: 'Escuro' }).click();
      const darkScheme = await page.evaluate(
        () => getComputedStyle(document.documentElement).colorScheme,
      );
      expect(darkScheme).toBe('dark');
      // Hover the plot itself: in a short daily period every bar can be a zero-height rectangle.
      const surface = page.locator('.recharts-surface').first();
      await surface.scrollIntoViewIfNeeded();
      await surface.hover({ position: { x: 300, y: 80 } });
      const cursorFill = await page
        .locator('.recharts-tooltip-cursor')
        .first()
        .evaluate((el) => getComputedStyle(el).fill);
      expect(cursorFill).not.toBe('rgb(204, 204, 204)');

      // Dropdown opens cleanly without clipping by header
      await page.getByRole('button', { name: /Idioma:/ }).click();
      const listRect = await page.getByRole('listbox').boundingBox();
      expect(listRect).not.toBeNull();
      expect(listRect!.height).toBeGreaterThan(50);
      await page.keyboard.press('Escape');

      // 360px mobile header: brand never touches refresh, mobile menu stays single-line
      await page.setViewportSize({ width: 360, height: 844 });
      const mob = await page.evaluate(() => {
        const h1 = document.querySelector('header h1')!.getBoundingClientRect();
        const refresh = document.querySelector('header button[aria-busy]')!.getBoundingClientRect();
        const menu = document
          .querySelector('header button[aria-controls="mobile-nav-panel"]')!
          .getBoundingClientRect();
        return { gap: refresh.left - h1.right, menuH: menu.height };
      });
      expect(mob.gap).toBeGreaterThanOrEqual(4);
      expect(mob.menuH).toBeLessThanOrEqual(46);
    } finally {
      await browser.close();
    }
  });
});
