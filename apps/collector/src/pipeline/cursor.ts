/** Backfill cursors carry the window being worked on plus the collector's own position. */
export const packCursor = (windowFrom: string, inner: string | null): string =>
  `${windowFrom}#${inner ?? ''}`;

export function unpackCursor(
  cursor: string | null,
): { windowFrom: string; inner: string | null } | null {
  if (cursor === null) return null;
  const i = cursor.indexOf('#');
  if (i < 0) return null;
  const inner = cursor.slice(i + 1);
  return { windowFrom: cursor.slice(0, i), inner: inner === '' ? null : inner };
}
