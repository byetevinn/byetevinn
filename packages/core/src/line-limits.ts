/** Maximum lines per file, as defined in AGENTS.md. */
export const LINE_LIMITS = { code: 300, test: 400 } as const;

export function limitFor(path: string): number {
  // Test files: *.test.* / *.spec.*, anything under a `tests/` folder (colocated or workspace-level).
  const isTest = /\.(test|spec)\.[cm]?[jt]sx?$/.test(path) || /(^|[\/])tests[\/]/.test(path);
  return isTest ? LINE_LIMITS.test : LINE_LIMITS.code;
}
