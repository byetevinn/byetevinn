import { expect, test } from '@playwright/test';

/** #28: bidirectional navigation — the dashboard footer links the README/analytics in the interface language. */
for (const [lang, profile, analytics] of [
  ['en', 'https://github.com/byetevinn/byetevinn#readme', '/blob/main/analytics/README.md'],
  ['pt-BR', '/blob/main/README.pt-BR.md', '/blob/main/analytics/README.pt-BR.md'],
] as const) {
  test(`footer links to the profile and analytics READMEs in ${lang}`, async ({ page }) => {
    await page.goto(`/byetevinn/?lang=${lang}`);
    const links = page.locator('footer a[href*="github.com/byetevinn/byetevinn"]');
    await expect(links).toHaveCount(2);
    const hrefs = await links.evaluateAll((a) => a.map((x) => x.getAttribute('href')));
    expect(hrefs[0]).toContain(profile);
    expect(hrefs[1]).toContain(analytics);
    for (const l of await links.all()) {
      await expect(l).toHaveAttribute('rel', /noopener/);
      await expect(l).toHaveAttribute('hreflang', lang);
    }
  });
}
