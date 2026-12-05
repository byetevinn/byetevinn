import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

test.describe('Export downloads (CSV & JSON)', () => {
  test('downloads rectangular CSV and valid JSON even with incomplete comparison without page errors', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto('/?area=activity');
    await page.getByRole('button', { name: /^Compare/ }).click();
    await page.getByRole('option', { name: /period/i }).click();
    await page.getByRole('button', { name: /Period A: from/i }).click();
    const periodADialog = page.getByRole('dialog');
    await periodADialog.getByRole('button', { name: 'Last 30 days' }).click();
    await periodADialog.getByRole('button', { name: 'Apply' }).click();
    await expect(
      page.getByText('Incomplete comparison will be exported as unavailable.'),
    ).toBeVisible();

    const csvDownloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export CSV' }).click();
    const csvDownload = await csvDownloadPromise;
    expect(csvDownload.suggestedFilename()).toMatch(/^byetevinn-.*\.csv$/);
    const csvPath = await csvDownload.path();
    const csvContent = await readFile(csvPath!, 'utf8');
    const lines = csvContent.trim().split('\n');
    expect(lines.length).toBeGreaterThanOrEqual(2);
    const colCount = lines[0]!.split(',').length;
    expect(colCount).toBe(29);
    for (const line of lines) {
      expect(line.split(',').length).toBe(colCount);
    }
    await expect(page.getByText('CSV downloaded.')).toBeVisible();

    const jsonDownloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export JSON' }).click();
    const jsonDownload = await jsonDownloadPromise;
    expect(jsonDownload.suggestedFilename()).toMatch(/^byetevinn-.*\.json$/);
    const jsonPath = await jsonDownload.path();
    const json = JSON.parse(await readFile(jsonPath!, 'utf8')) as {
      exportSchemaVersion: string;
      comparison: {
        a: { label: string };
        b: { label: string };
        comparable: boolean;
        reason: string;
      };
    };
    expect(json.exportSchemaVersion).toBe('2.5.0');
    expect(json.comparison.comparable).toBe(false);
    expect(json.comparison.reason).toBe('invalid_dates');
    expect(json.comparison.a.label).toBeTruthy();
    expect(json.comparison.b.label).toBe('');
    await expect(page.getByText('JSON downloaded.')).toBeVisible();

    expect(errors).toEqual([]);
  });
});
