const FORMULA_PREFIX = /^[=+\-@\t\r]/;
const PLAIN_NUMBER = /^-?\d+(\.\d+)?$/;

/** Neutralizes spreadsheet formula injection (OWASP CSV injection prevention). */
export function sanitizeCsvCell(raw: string): string {
  const safe = FORMULA_PREFIX.test(raw) ? `'${raw}` : raw;
  const escaped = safe.replace(/"/g, '""');
  return /[",\n\r]/.test(escaped) ? `"${escaped}"` : escaped;
}

/** Legitimate numbers (including negatives such as net growth) are written as-is; text is sanitized. */
export const cell = (raw: string, numeric = false): string =>
  numeric && PLAIN_NUMBER.test(raw) ? raw : sanitizeCsvCell(raw);
