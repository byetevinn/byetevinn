// Renders the profile preview READMEs through GitHub's own Markdown sanitizer (`gh api markdown`) and a local
// GitHub-like stylesheet (SIMULATED chrome, not github.com), serves them on a free local port and measures them.
// Usage: node scripts/diagnostics/profile-preview.mjs [port] [outDir]   (default 5301; never 5188/5189/88/189)
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { symlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '../..');
const OUT = process.argv[3] ?? resolve(tmpdir(), 'profile-preview'); // renders + screenshots never enter the repository
const PORT = Number(process.argv[2] ?? 5301);
if ([5188, 5189, 88, 189].includes(PORT)) throw new Error('reserved port');
const { chromium } = createRequire(resolve(ROOT, 'apps/dashboard/package.json'))(
  '@playwright/test',
);

const CSS = `
:root{--bg:#fff;--fg:#1f2328;--mut:#59636e;--bd:#d1d9e0;--lk:#0969da;--cb:#f6f8fa;color-scheme:light}
@media (prefers-color-scheme:dark){:root{--bg:#0d1117;--fg:#f0f6fc;--mut:#9198a1;--bd:#3d444d;--lk:#4493f8;--cb:#151b23;color-scheme:dark}}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans",Helvetica,Arial,sans-serif}
article{max-width:880px;margin:0 auto;padding:32px;box-sizing:border-box;word-wrap:break-word}
@media (max-width:640px){article{padding:16px}}
h1,h2{border-bottom:1px solid var(--bd);padding-bottom:.3em;margin:24px 0 16px;line-height:1.25}h1{font-size:2em}h2{font-size:1.5em}
a{color:var(--lk);text-decoration:none}a:hover{text-decoration:underline}
img{max-width:100%;vertical-align:middle}picture{display:inline}
table{border-collapse:collapse;display:block;width:max-content;max-width:100%;overflow:auto;margin:0 0 16px}
th,td{padding:6px 13px;border:1px solid var(--bd)}tr:nth-child(2n){background:var(--cb)}
ul{padding-left:2em}code{background:var(--cb);padding:.2em .4em;border-radius:6px;font-size:85%}sub{color:var(--mut)}p{margin:0 0 16px}`;

const PAGES = [
  ['profile', 'en', 'README.md', '/'],
  ['profile', 'pt-BR', 'README.pt-BR.md', '/'],
  ['analytics', 'en', 'analytics/README.md', '/analytics/'],
  ['analytics', 'pt-BR', 'analytics/README.pt-BR.md', '/analytics/'],
];
rmSync(OUT, { recursive: true, force: true });
mkdirSync(resolve(OUT, '_render'), { recursive: true });
symlinkSync(resolve(ROOT, 'assets'), resolve(OUT, 'assets'));
symlinkSync(resolve(ROOT, 'analytics'), resolve(OUT, 'analytics'));
for (const [kind, lang, file, base] of PAGES) {
  const html = execFileSync(
    'gh',
    ['api', 'markdown', '-f', 'mode=gfm', '-F', `text=@${resolve(ROOT, file)}`],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] },
  );
  writeFileSync(
    resolve(OUT, `_render/${kind}.${lang}.html`),
    `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><base href="${base}"><style>${CSS}</style></head><body><article>${html}</article></body></html>`,
  );
}
const server = spawn(
  'python3',
  ['-I', '-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', OUT],
  { stdio: 'ignore' },
);
await new Promise((r) => setTimeout(r, 1200));
const targets = [...PAGES.map(([k, l]) => [`${k}`, l, `/_render/${k}.${l}.html`])];
const VPS = [
  ['desktop', 1280, 900],
  ['tablet', 768, 1024],
  ['mobile', 390, 844],
];
const browser = await chromium.launch();
const report = [];
mkdirSync(resolve(OUT, 'screenshots'), { recursive: true });
for (const [kind, lang, path] of targets)
  for (const theme of ['light', 'dark'])
    for (const [vp, width, height] of VPS) {
      const ctx = await browser.newContext({
        viewport: { width, height },
        colorScheme: theme,
        deviceScaleFactor: vp === 'mobile' ? 2 : 1,
      });
      const page = await ctx.newPage();
      await page.goto(`http://127.0.0.1:${PORT}${path}`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(600);
      const m = await page.evaluate(() => {
        const imgs = [...document.images];
        const small = imgs
          .filter(
            (i) =>
              i.complete &&
              i.naturalWidth > 0 &&
              i.getBoundingClientRect().width < i.naturalWidth * 0.98 &&
              i.naturalWidth < 400,
          )
          .map((i) => i.currentSrc.split('/').pop());
        return {
          overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
          images: imgs.length,
          loaded: imgs.filter((i) => i.complete && i.naturalWidth > 0).length,
          noAlt: imgs.filter((i) => i.getAttribute('alt') === null).length,
          downscaledSmallAssets: small,
          minImgH: Math.min(
            ...imgs.map((i) => i.getBoundingClientRect().height).filter((h) => h > 0),
          ),
          links: [...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')),
        };
      });
      const shot = `${kind}.${lang}.${theme}.${vp}.png`;
      await page.screenshot({ path: resolve(OUT, 'screenshots', shot), fullPage: true });
      report.push({ page: kind, lang, theme, vp, ...m, links: undefined, shot });
      if (theme === 'light' && vp === 'desktop')
        report.links = { ...(report.links ?? {}), [`${kind}.${lang}`]: m.links };
      await ctx.close();
    }
await browser.close();
server.kill();
// Relative link targets must exist (external ones are only listed).
const bad = [];
for (const [key, links] of Object.entries(report.links ?? {})) {
  const dir = key.startsWith('analytics') ? 'analytics' : '';
  for (const href of links) {
    if (/^(https?:|#|mailto:)/.test(href)) continue;
    const target = resolve(ROOT, dir, href.split('#')[0]);
    if (!existsSync(target)) bad.push(`${key}: ${href}`);
  }
}
writeFileSync(
  resolve(OUT, 'screenshots/report.json'),
  JSON.stringify({ cases: report, brokenRelativeLinks: bad }, null, 1),
);
const total = report.length;
console.log(
  JSON.stringify(
    {
      total,
      overflow: report.filter((r) => r.overflow).map((r) => r.shot),
      notLoaded: report
        .filter((r) => r.loaded !== r.images)
        .map((r) => `${r.shot} ${r.loaded}/${r.images}`),
      noAlt: report.filter((r) => r.noAlt).map((r) => r.shot),
      downscaled: report
        .filter((r) => r.downscaledSmallAssets.length)
        .map((r) => `${r.shot}: ${[...new Set(r.downscaledSmallAssets)].join(',')}`),
      brokenRelativeLinks: bad,
    },
    null,
    1,
  ),
);
