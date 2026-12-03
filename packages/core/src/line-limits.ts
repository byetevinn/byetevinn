/** Maximum lines per file, as defined in AGENTS.md. */
export const LINE_LIMITS = { code: 300, test: 400 } as const;

export function limitFor(path: string): number {
  return /\.test\.[cm]?[jt]sx?$/.test(path) ? LINE_LIMITS.test : LINE_LIMITS.code;
}
