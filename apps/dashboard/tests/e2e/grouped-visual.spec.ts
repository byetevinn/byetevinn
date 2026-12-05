import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

const AB = 'compare=periods&af=2026-01-29&at=2026-02-04&bf=2026-01-22&bt=2026-01-28';
const ALL15 = [
  'officialContributions',
  'commitsObserved',
  'prsCreated',
  'prsMergedAuthored',
  'prsClosedUnmerged',
  'issuesCreated',
  'issuesClosedAuthored',
  'reviewsSubmitted',
  'linesAdded',
  'linesRemoved',
  'linesModified',
  'netGrowth',
  'rawVolume',
  'adjustedVolume',
  'excludedVolume',
].join(',');
const COMBOS = [
  ['prsCreated,prsMergedAuthored', 2],
  ['linesAdded,linesRemoved', 2],
  ['officialContributions,commitsObserved', 2],
  ['commitsObserved,prsCreated,issuesCreated,reviewsSubmitted', 4],
] as const;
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
const url = (m: string, extra = '', ab = true, lang = 'en') =>
  `/byetevinn/?area=activity&granularity=day&lang=${lang}${ab ? `&${AB}` : ''}&metrics=${m}${extra}`;
const charts = (page: Page) => page.getByTestId('comparison-chart');

test.describe('Grouped = visual grouping, never a sum (#162, B13)', () => {
  for (const ab of [true, false]) {
    test(`the four combinations that used to be blocked share ONE chart (${ab ? 'A/B' : 'single range'})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1280, height: 900 });
      for (const [metrics, n] of COMBOS) {
        await page.goto(url(metrics, '&cmode=grouped', ab));
        await expect(charts(page), metrics).toHaveCount(1);
        await expect(page.locator('[data-legend]'), metrics).toHaveCount(ab ? n * 2 : n);
        await expect(page.getByRole('radio', { name: 'Grouped' })).toHaveAttribute(
          'aria-checked',
          'true',
        );
        await expect(page.getByRole('radio', { name: 'Grouped' })).not.toHaveAttribute(
          'aria-disabled',
          'true',
        );
        await expect(page.getByText(/Nothing is added up/).first()).toBeVisible();
      }
    });
  }

  for (const ab of [true, false]) {
    test(`all 15 metrics in both modes (${ab ? 'A/B' : 'single range'}): grouped by scale, separate one per metric`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto(url(ALL15, '&cmode=grouped', ab));
      await expect(page.locator('.recharts-wrapper')).toHaveCount(5);
      await expect(page.locator('[data-legend]')).toHaveCount(ab ? 30 : 15);
      await page.getByRole('radio', { name: 'Separate' }).click();
      await expect(page).toHaveURL(/cmode=separate/);
      await expect(page.locator('.recharts-wrapper')).toHaveCount(15);
      // single metrics without A/B use the single-series chart (no comparison-chart region)
      await page.goto(url(ALL15, '&cmode=separate', ab));
      await expect(page.getByRole('radio', { name: 'Separate' })).toHaveAttribute(
        'aria-checked',
        'true',
      );
      await expect(page.locator('.recharts-wrapper')).toHaveCount(15);
    });
  }

  test('every chart has a common X axis, a Y axis with a named scale and a grid (A/B and single range)', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    for (const ab of [true, false]) {
      await page.goto(url('linesAdded,linesRemoved,commitsObserved', '&cmode=grouped', ab));
      // without A/B a lone metric (commits) keeps the single-series chart, so only the lines chart is a group
      const n = ab ? 2 : 1;
      await expect(charts(page)).toHaveCount(n);
      for (let i = 0; i < n; i++) {
        const c = charts(page).nth(i);
        await expect(c.locator('.recharts-xAxis')).toHaveCount(1);
        await expect(c.locator('.recharts-yAxis')).toHaveCount(1);
        await expect(c.locator('.recharts-cartesian-grid')).toHaveCount(1);
      }
      await expect(charts(page).first().locator('.recharts-label').first()).toContainText(/Lines/);
    }
  });

  test('legend hides and shows a series temporarily; selection, URL and export do not change (mouse and keyboard)', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(url('prsCreated,prsMergedAuthored', '&cmode=grouped&chart=line'));
    const before = page.url();
    await expect(page.locator('.recharts-line')).toHaveCount(4);
    const first = page.locator('[data-legend="a0"]');
    await expect(first).toHaveAttribute('aria-pressed', 'true');
    await first.click();
    await expect(first).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('.recharts-line')).toHaveCount(3);
    expect(page.url()).toBe(before);
    await expect(page.getByTestId('metric-multiselect').getByRole('button').first()).toContainText(
      '2 metrics',
    );
    // export still carries both metrics, hidden or not
    const dl = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export CSV' }).click();
    const csv = await readFile((await (await dl).path())!, 'utf8');
    expect(csv).toContain('prsCreated');
    expect(csv).toContain('prsMergedAuthored');
    expect(csv).not.toMatch(/,events,/);
    // keyboard: Space toggles it back
    await first.focus();
    await page.keyboard.press('Space');
    await expect(first).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.recharts-line')).toHaveCount(4);
  });

  test('bars and lines in grouped and separate, with and without A/B; bars side by side (not stacked)', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    for (const ab of [true, false]) {
      await page.goto(
        url('prsCreated,prsMergedAuthored,prsClosedUnmerged', '&cmode=grouped&chart=bar', ab),
      );
      await expect(page.locator('.recharts-bar')).toHaveCount(ab ? 6 : 3);
      expect(
        await page
          .locator('.recharts-bar-rectangle')
          .first()
          .evaluate((e) => e.closest('[stack-id],[stackid]') === null),
      ).toBe(true);
      await page.getByTestId('chart-type').getByRole('button', { name: 'Line' }).click();
      // line is the default, so the explicit preference leaves the URL
      await expect(page).not.toHaveURL(/chart=bar/);
      await expect(page.locator('.recharts-line')).toHaveCount(ab ? 6 : 3);
    }
  });

  test('tooltip names the series, value, unit, real date and status (A/B distinguishable beyond colour)', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(url('commitsObserved,prsCreated', '&cmode=grouped&chart=line'));
    const box = (await page.locator('.recharts-surface').first().boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
    const tip = page.locator('.recharts-tooltip-wrapper');
    await expect(tip).toContainText('Commits');
    await expect(tip).toContainText('PRs created');
    await expect(tip).toContainText(/A · 2026-/);
    await expect(tip).toContainText(/B · 2026-/);
    await expect(tip).toContainText(/Observed|Zero observed|n\/a/);
    await expect(page.locator('[data-legend="b0"]')).toContainText(/ B 2026-/);
  });

  test('mode and selection survive reload, back and forward; old cmode=grouped links open', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(url('linesAdded,linesRemoved,commitsObserved', '&cmode=grouped'));
    await expect(charts(page)).toHaveCount(2);
    await page.getByRole('radio', { name: 'Separate' }).click();
    await expect(charts(page)).toHaveCount(3);
    await page.reload();
    await expect(charts(page)).toHaveCount(3);
    await page.goBack();
    await expect(charts(page)).toHaveCount(2);
    await page.goForward();
    await expect(charts(page)).toHaveCount(3);
  });

  test('metric with no published value stays identified while the others remain visible (n/a)', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(
      url(
        'commitsObserved,reviewsSubmitted',
        '&cmode=grouped&range=history&granularity=month',
        false,
      ),
    );
    await expect(charts(page)).toHaveCount(1);
    await expect(page.locator('[data-legend]')).toHaveCount(2);
    await expect(page.getByRole('radio', { name: 'Grouped' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  test('table, chart and export agree for the grouped series', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(url('prsCreated,prsMergedAuthored', '&cmode=grouped'));
    await charts(page)
      .getByRole('button', { name: /(Chart data|Dados do gráfico)/ })
      .focus();
    await page.keyboard.press('Enter');
    await expect(charts(page).locator('tbody tr')).toHaveCount(14);
    const dl = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export CSV' }).click();
    const lines = (await readFile((await (await dl).path())!, 'utf8')).trim().split('\n');
    expect(lines.filter((l) => l.startsWith('comparison_series,'))).toHaveLength(2);
    expect(lines.filter((l) => l.startsWith('comparison_point,'))).toHaveLength(14);
  });

  test('large fixture: 15 metrics grouped and separate render within budget (density 30 series)', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const cmode of ['grouped', 'separate'] as const) {
      const t0 = Date.now();
      await page.goto(
        `/byetevinn/?area=activity&scenario=large&granularity=day&lang=en&compare=last30&metrics=${ALL15}&cmode=${cmode}`,
      );
      await expect(charts(page).first()).toBeVisible({ timeout: 30_000 });
      const ms = Date.now() - t0;
      console.log(`large 15 metrics ${cmode}: ${ms} ms to first chart`);
      expect(ms, cmode).toBeLessThan(15_000);
      const t1 = Date.now();
      await page.locator('[data-legend="a0"]').first().click();
      expect(Date.now() - t1, 'legend toggle latency').toBeLessThan(1500);
    }
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`8 viewports × EN/PT: 15 metrics grouped with A/B, no overflow, touch targets, reduced motion, ${theme}`, async ({
      browser,
    }) => {
      test.setTimeout(120_000);
      const ctx = await browser.newContext({ colorScheme: theme, reducedMotion: 'reduce' });
      const page = await ctx.newPage();
      for (const [w, h] of VIEWPORTS) {
        await page.setViewportSize({ width: w, height: h });
        for (const lang of ['en', 'pt-BR']) {
          await page.goto(url(ALL15, '&cmode=grouped', true, lang));
          await expect(charts(page).first()).toBeVisible();
          const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
          );
          expect(overflow, `${w}x${h} ${lang}`).toBe(false);
          if (w <= 390) {
            const box = (await page.locator('[data-legend]').first().boundingBox())!;
            expect(box.height, 'legend touch target').toBeGreaterThanOrEqual(43);
          }
        }
      }
      await ctx.close();
    });
  }
});
