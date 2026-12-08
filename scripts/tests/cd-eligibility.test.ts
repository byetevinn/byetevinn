import { describe, expect, it } from 'vitest';
import { isDashboardDeployEligible } from '../lib/cd-eligibility.ts';

describe('CD eligibility (deploy-pages)', () => {
  it('triggers deploy for real dashboard production inputs, dependencies, lockfile, and root config', () => {
    expect(isDashboardDeployEligible(['apps/dashboard/src/app/App.tsx'])).toBe(true);
    expect(isDashboardDeployEligible(['packages/i18n/src/index.ts'])).toBe(true);
    expect(isDashboardDeployEligible(['packages/design/src/index.ts'])).toBe(true);
    expect(isDashboardDeployEligible(['packages/contracts/src/index.ts'])).toBe(true);
    expect(isDashboardDeployEligible(['pnpm-lock.yaml'])).toBe(true);
    expect(isDashboardDeployEligible(['package.json'])).toBe(true);
    expect(isDashboardDeployEligible(['tsconfig.base.json'])).toBe(true);
  });

  it('skips deploy for docs, governance, generated data, collector-only, or test-only changes', () => {
    expect(isDashboardDeployEligible([])).toBe(false);
    expect(isDashboardDeployEligible(null)).toBe(false);
    expect(isDashboardDeployEligible(['docs/roadmap.md', 'README.md', 'CHANGELOG.md'])).toBe(false);
    expect(isDashboardDeployEligible(['generated/status.json'])).toBe(false);
    expect(isDashboardDeployEligible(['apps/collector/src/pipeline/runner.ts'])).toBe(false);
    expect(isDashboardDeployEligible(['apps/dashboard/tests/e2e/smoke.spec.ts'])).toBe(false);
    expect(
      isDashboardDeployEligible(['apps/dashboard/src/shared/lib/tests/app-version.test.ts']),
    ).toBe(false);
  });
});
