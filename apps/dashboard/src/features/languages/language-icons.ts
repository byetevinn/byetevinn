import manifest from './logos/manifest.json' with { type: 'json' };

/** One logo of the versioned local catalog (see `logos/manifest.json` for provenance and licence). */
export interface LogoEntry {
  id: string;
  name: string;
  aliases: string[];
  file: string;
}

export type LanguageVisual =
  { kind: 'logo'; entry: LogoEntry } | { kind: 'shell' } | { kind: 'other' } | { kind: 'fallback' };

export const LOGO_ENTRIES: readonly LogoEntry[] = manifest.entries;

const norm = (s: string): string => s.trim().toLowerCase();

const BY_KEY = new Map<string, LogoEntry>();
for (const e of LOGO_ENTRIES) {
  for (const key of [e.name, e.id, ...e.aliases]) BY_KEY.set(norm(key), e);
}

/** Generic shells have no logo of their own: only `Bash` itself gets the Bash logo. */
const GENERIC_SHELL = new Set([
  'shell',
  'sh',
  'zsh',
  'fish',
  'shell script',
  'shellscript',
  'ksh',
  'csh',
]);
const OTHER = new Set(['other', 'others', 'outros', 'outras', 'outro']);

/** Deterministic resolution: name or alias (case-insensitive) → authentic logo, else a semantic icon. */
export function resolveLanguage(name: string): LanguageVisual {
  const key = norm(name);
  const logo = BY_KEY.get(key);
  if (logo) return { kind: 'logo', entry: logo };
  if (GENERIC_SHELL.has(key)) return { kind: 'shell' };
  if (OTHER.has(key)) return { kind: 'other' };
  return { kind: 'fallback' };
}

export const LOGO_MANIFEST = {
  source: manifest.source,
  version: manifest.version,
  license: manifest.license,
};
