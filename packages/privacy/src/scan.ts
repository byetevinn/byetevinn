export interface Finding {
  path: string;
  rule: string;
}

const RULES: Array<[string, RegExp]> = [
  ['token', /\b(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16})\b/],
  ['url', /\b[a-z][a-z0-9+.-]*:\/\/\S+/i],
  ['git-url', /\bgit@[\w.-]+:\S+/i],
  ['sha', /\b[0-9a-f]{40}\b/i],
  ['email', /[\w.+-]+@[\w-]+\.[\w.-]+/],
  ['path', /(^|\s)(\/(home|Users|var|etc|opt)\/|[A-Za-z]:\\)/],
  ['private-key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
];

/** Walks every string (keys included) of an arbitrary value and reports sensitive patterns. */
export function findSensitiveStrings(value: unknown, path = '$'): Finding[] {
  if (typeof value === 'string') return scanString(value, path);
  if (Array.isArray(value))
    return value.flatMap((v, i) => findSensitiveStrings(v, `${path}[${i}]`));
  if (value !== null && typeof value === 'object') {
    return Object.entries(value).flatMap(([k, v]) => [
      ...scanString(k, `${path}.<key:${k.length}>`),
      ...findSensitiveStrings(v, `${path}.${k}`),
    ]);
  }
  return [];
}

function scanString(text: string, path: string): Finding[] {
  return RULES.filter(([, re]) => re.test(text)).map(([rule]) => ({ path, rule }));
}
