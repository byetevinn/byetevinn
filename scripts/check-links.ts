import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

/** Deliverables planned in the roadmap that may be linked before they exist. */
export const FUTURE_TARGETS = new Set([
  'README.pt-BR.md',
  'analytics/README.md',
  'analytics/README.pt-BR.md',
  'docs/metrics.md',
  'docs/operations.md',
  'docs/design-system.md',
  'LICENSE',
]);

const SKIP = new Set(['node_modules', '.git', 'dist', 'coverage']);
const LINK = /\[[^\]]*\]\(([^)\s]+)\)/g;

function markdownFiles(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    if (SKIP.has(n)) continue;
    const p = join(dir, n);
    if (statSync(p).isDirectory()) markdownFiles(p, out);
    else if (n.endsWith('.md')) out.push(p);
  }
  return out;
}

/** Checks relative links only; external URLs are not fetched (offline, deterministic). */
export function brokenLinks(root: string, files = markdownFiles(root)): string[] {
  const broken: string[] = [];
  for (const file of files) {
    for (const m of readFileSync(file, 'utf8').matchAll(LINK)) {
      const href = (m[1] ?? '').split('#')[0] ?? '';
      if (href === '' || /^[a-z][a-z0-9+.-]*:/i.test(href)) continue;
      const target = resolve(dirname(file), href);
      const rel = target.slice(resolve(root).length + 1).replaceAll('\\', '/');
      if (!existsSync(target) && !FUTURE_TARGETS.has(rel)) broken.push(`${file}: ${href}`);
    }
  }
  return broken;
}

if (process.argv[1]?.endsWith('check-links.ts')) {
  const bad = brokenLinks('.');
  if (bad.length > 0) {
    console.error(bad.join('\n'));
    process.exit(1);
  }
  console.log('check:links OK');
}
