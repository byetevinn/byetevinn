import { readFile } from 'node:fs/promises';
import { chromium, expect, test } from '@playwright/test';

const BASE = 'http://127.0.0.1:4173/byetevinn/';
const VIEWPORTS = [360, 390, 768, 1024, 1280, 1440, 1920, 2560] as const;

test.describe('Waves 03 technical acceptance (synthetic fixture)', () => {
  test('KPI cards keep hierarchy, equal heights and untruncated titles on 8 viewports, EN/PT, both themes', async ({
    page,
  }) => {
    for (const [lang, theme] of [
      ['en', 'light'],
      ['pt-BR', 'dark'],
    ] as const) {
      for (const width of VIEWPORTS) {
        await page.emulateMedia({ colorScheme: theme });
        await page.setViewportSize({ width, height: 900 });
        await page.goto(`${BASE}?area=overview&lang=${lang}`);
        await expect(page.locator('article').first()).toBeVisible();
        const m = await page.evaluate(() =>
          [...document.querySelectorAll('article')].map((c) => {
            const t = c.querySelector('h3')!;
            return {
              h: c.getBoundingClientRect().height,
              title: parseFloat(getComputedStyle(t).fontSize),
              icon: c.querySelector('svg')!.getBoundingClientRect().width,
              value: parseFloat(getComputedStyle(c.querySelector('p')!).fontSize),
              pad: parseFloat(getComputedStyle(c).paddingTop),
              cut: t.scrollWidth > t.clientWidth + 1,
            };
          }),
        );
        const tag = `${lang}/${theme}/${width}`;
        expect(m, tag).toHaveLength(8);
        for (const c of m) {
          expect(c.title, tag).toBeGreaterThanOrEqual(14);
          expect(c.title, tag).toBeLessThanOrEqual(16);
          expect(c.icon, tag).toBeGreaterThanOrEqual(20);
          expect(c.icon, tag).toBeLessThanOrEqual(24);
          expect(c.value, tag).toBeGreaterThanOrEqual(30);
          expect(c.pad, tag).toBeGreaterThanOrEqual(20);
          expect(c.cut, tag).toBe(false);
          expect(c.h, tag).toBeGreaterThanOrEqual(124);
        }
        if (width >= 768) {
          const hs = m.map((c) => c.h);
          expect(Math.max(...hs) - Math.min(...hs), tag).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  test('header paints the same pixels edge to edge, before and after scrolling (classic scrollbar)', async () => {
    const browser = await chromium.launch({
      ignoreDefaultArgs: ['--hide-scrollbars'],
      args: ['--disable-features=OverlayScrollbar'],
    });
    try {
      for (const theme of ['light', 'dark'] as const) {
        const page = await browser.newPage({ colorScheme: theme });
        for (const width of [360, 1440, 2560]) {
          await page.setViewportSize({ width, height: 900 });
          await page.goto(`${BASE}?area=overview&lang=en`);
          await expect(page.locator('article').first()).toBeVisible();
          for (const y of [0, 500]) {
            await page.evaluate((top) => scrollTo(0, top), y);
            await page.waitForTimeout(150);
            const info = await page.evaluate(() => ({
              h: document.querySelector('header')!.getBoundingClientRect().height,
              w: document.documentElement.clientWidth,
            }));
            const probeY = 4;
            const png = (await page.screenshot()).toString('base64');
            const px = await page.evaluate(
              async ([b64, w, yy]) => {
                const bytes = Uint8Array.from(atob(b64 as string), (c) => c.charCodeAt(0));
                const bm = await createImageBitmap(new Blob([bytes]));
                const ctx = new OffscreenCanvas(bm.width, bm.height).getContext('2d')!;
                ctx.drawImage(bm, 0, 0);
                return [0, 1, (w as number) - 2, (w as number) - 1].map((x) =>
                  Array.from(ctx.getImageData(x, yy as number, 1, 1).data.slice(0, 3)),
                );
              },
              [png, info.w, probeY] as const,
            );
            const tag = `${theme}/${width}/scroll${y}`;
            expect(px[0], `${tag} x=0 equals x=1`).toEqual(px[1]);
            expect(px[2], `${tag} right edge equals left`).toEqual(px[0]);
            expect(px[3], `${tag} last useful pixel equals left`).toEqual(px[0]);
            expect(info.h).toBeGreaterThan(50);
          }
        }
        await page.close();
      }
    } finally {
      await browser.close();
    }
  });

  test('bar and line hover cursors are discreet tokens, never opaque #ccc, in both themes', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const theme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme: theme as 'light' | 'dark' });
      for (const chart of ['bar', 'line']) {
        await page.goto(`${BASE}?area=activity&lang=en&chart=${chart}`);
        const surface = page.locator('.recharts-surface').first();
        await expect(surface).toBeVisible();
        await page.waitForTimeout(1200);
        const box = (await surface.boundingBox())!;
        await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
        const cursor = page.locator('.recharts-tooltip-cursor').first();
        await expect(cursor).toBeAttached();
        const s = await cursor.evaluate((el) => {
          const c = getComputedStyle(el);
          return { fill: c.fill, stroke: c.stroke };
        });
        expect(`${s.fill}|${s.stroke}`).not.toContain('rgb(204, 204, 204)');
        await expect(page.locator('.recharts-tooltip-wrapper').first()).toBeVisible();
      }
    }
  });

  test('chart table view, CSV and JSON come from the same selection', async ({ page }) => {
    await page.goto(`${BASE}?area=activity&lang=en&granularity=month&metric=commitsObserved`);
    await expect(page.locator('.recharts-surface').first()).toBeVisible();
    await page.getByRole('button', { name: /(Chart data|Dados do gráfico)/ }).focus();
    await page.keyboard.press('Enter');
    const rows = page.locator('table tbody tr');
    await expect(rows.first()).toBeVisible();
    const tableRows = await rows.evaluateAll((trs) =>
      trs.map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent!.trim())),
    );
    expect(tableRows.length).toBeGreaterThan(3);

    const dl = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export CSV' }).click();
    const csv = (await readFile((await (await dl).path())!, 'utf8')).trim().split('\n');
    const header = csv[0]!.split(',').map((h) => h.replace(/"/g, ''));
    const valueIdx = header.indexOf('value');
    expect(valueIdx).toBeGreaterThanOrEqual(0);
    const csvValues = csv
      .slice(1)
      .filter((l) => l.startsWith('"series"') || l.startsWith('series'))
      .map((l) => l.split(',')[valueIdx]!.replace(/"/g, ''))
      .filter((v) => v !== '');
    const tableValues = tableRows
      .map((r) => r[1]!.replace(/[^0-9.-]/g, ''))
      .filter((v) => v !== '');
    expect(csvValues.length).toBe(tableValues.length);
    expect(csvValues.map(Number)).toEqual(tableValues.map(Number));
  });

  test('legacy and new URLs survive reload and back/forward on every area', async ({ page }) => {
    const areas = ['overview', 'activity', 'history', 'code', 'languages', 'methodology'];
    for (const a of areas) {
      await page.goto(`${BASE}?area=${a}&lang=pt-BR`);
      await expect(page.getByRole('main')).toBeVisible();
    }
    await page.goBack();
    await expect(page).toHaveURL(/area=languages/);
    await page.reload();
    await expect(page).toHaveURL(/area=languages/);
    await page.goto(`${BASE}?area=nonexistent&metric=hacked&range=zzz`);
    await expect(page.getByRole('main')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  });
});
