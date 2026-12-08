import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'coverage']);
const SKIP_FILES = /(pnpm-lock\.yaml|\.png|\.jpg|\.svg)$/;
const RULES: Array<[string, RegExp]> = [
  ['github-token', /\b(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})\b/],
  ['private-key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['aws-key', /\bAKIA[0-9A-Z]{16}\b/],
];

function files(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    if (SKIP_DIRS.has(n)) continue;
    const p = join(dir, n);
    if (statSync(p).isDirectory()) files(p, out);
    else if (!SKIP_FILES.test(n) && statSync(p).size < 2_000_000) out.push(p);
  }
  return out;
}

const FORBIDDEN_FILENAMES = /(^|\/)(authorization\.json|seal\.key|state\.sqlite(-wal|-shm)?)$/;

/** Reports rule and file only, never the matched text. Test canaries are built at runtime. */
export function findContentLeaks(p: string, text: string): string[] {
  const hits: string[] = [];
  if (FORBIDDEN_FILENAMES.test(p)) {
    hits.push(`${p}: forbidden-private-file`);
    return hits;
  }
  if (SKIP_FILES.test(p)) return hits;
  for (const [rule, re] of RULES) if (re.test(text)) hits.push(`${p}: ${rule}`);
  return hits;
}

export function findLeaks(paths: string[]): string[] {
  const hits: string[] = [];
  for (const p of paths) {
    if (FORBIDDEN_FILENAMES.test(p)) {
      hits.push(`${p}: forbidden-private-file`);
      continue;
    }
    const text = readFileSync(p, 'utf8');
    hits.push(...findContentLeaks(p, text));
  }
  return hits;
}

if (process.argv[1]?.endsWith('check-privacy.ts')) {
  const hits = findLeaks(files('.'));
  if (hits.length > 0) {
    console.error(hits.join('\n'));
    process.exit(1);
  }
  console.log('check:privacy OK');
}
