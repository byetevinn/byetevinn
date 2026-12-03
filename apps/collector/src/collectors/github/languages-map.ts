import { LANGUAGES } from '@byetevinn/contracts';

type Lang = (typeof LANGUAGES)[number];

/**
 * Deterministic language of a changed file: by exact file name first, then by extension. Anything
 * not listed is unclassified (never guessed). Ambiguous extensions are mapped conservatively:
 * `.h`, `.ts`-named media (`.ts` is TypeScript here), `.m`, `.v`, `.pl` and similar are left out.
 */
const BY_NAME: Record<string, Lang> = { Dockerfile: 'Dockerfile' };
const BY_EXT: Record<string, Lang> = {
  ts: 'TypeScript',
  tsx: 'TypeScript',
  mts: 'TypeScript',
  cts: 'TypeScript',
  js: 'JavaScript',
  jsx: 'JavaScript',
  mjs: 'JavaScript',
  cjs: 'JavaScript',
  py: 'Python',
  html: 'HTML',
  htm: 'HTML',
  css: 'CSS',
  scss: 'CSS',
  sh: 'Shell',
  bash: 'Shell',
  sql: 'SQL',
  md: 'Markdown',
  json: 'JSON',
  yml: 'YAML',
  yaml: 'YAML',
};

export function languageOf(path: string): Lang | null {
  const name = path.split('/').pop() ?? path;
  if (BY_NAME[name]) return BY_NAME[name]!;
  const dot = name.lastIndexOf('.');
  if (dot <= 0) return null;
  return BY_EXT[name.slice(dot + 1).toLowerCase()] ?? null;
}
