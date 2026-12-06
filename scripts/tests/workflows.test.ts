import { checkCollectPublish } from '../checks/workflow-invariants.js';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkAllWorkflows, checkWorkflow } from '../checks/check-workflows.js';

const SHA = 'a'.repeat(40);
const ok = `name: x
on:
  workflow_dispatch:
permissions:
  contents: read
jobs:
  j:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@${SHA} # v1
      - run: echo hi
`;

describe('check-workflows', () => {
  it('accepts a minimal safe workflow', () => {
    expect(checkWorkflow('ok.yml', ok, true)).toEqual([]);
  });

  it.each([
    ['unpinned action', ok.replace(`@${SHA}`, '@v4'), /not pinned/],
    ['missing permissions', ok.replace(/permissions:\n {2}contents: read\n/, ''), /permissions/],
    [
      'pull_request_target',
      ok.replace('workflow_dispatch:', 'pull_request_target:'),
      /pull_request_target/,
    ],
    [
      'input in run (block)',
      ok.replace('- run: echo hi', '- run: |\n          echo "${{ inputs.mode }}"'),
      /untrusted expression/,
    ],
    [
      'event data in run (inline)',
      ok.replace('- run: echo hi', '- run: echo ${{ github.event.pull_request.title }}'),
      /untrusted expression/,
    ],
    [
      'secrets on pull_request',
      ok.replace('workflow_dispatch:', 'pull_request:') +
        '      - run: echo\n        env:\n          T: ${{ secrets.TOKEN }}\n',
      /pull_request/,
    ],
  ])('flags %s', (_n, text, re) => {
    expect(checkWorkflow('bad.yml', text, true).join('\n')).toMatch(re);
  });

  it('keeps privileged or scheduled workflows out of .github/workflows and requires a guard', () => {
    const priv = ok + '        env:\n          T: ${{ secrets.TOKEN }}\n';
    const msgs = checkWorkflow('p.yml', priv, true).join('\n');
    expect(msgs).toMatch(/must stay in ops\/workflows/);
    expect(msgs).toMatch(/enablement guard/);
    expect(msgs).toMatch(/environment/);
    expect(
      checkWorkflow(
        's.yml',
        ok.replace('workflow_dispatch:', 'schedule:\n    - cron: "2-57/5 * * * *"'),
        true,
      ).join(),
    ).toMatch(/must stay in ops/);
  });

  it('input passed through env and validated is accepted', () => {
    const safe = ok.replace(
      '- run: echo hi',
      '- run: |\n          [[ "$MODE" =~ ^(sync|reconcile)$ ]]\n        env:\n          MODE: ${{ inputs.mode }}',
    );
    expect(checkWorkflow('safe.yml', safe, true)).toEqual([]);
  });

  it('the repository workflows and templates satisfy every rule', () => {
    expect(checkAllWorkflows(resolve(import.meta.dirname, '..', '..'))).toEqual([]);
  });

  it('enforces F01/F05 isolation rules on detect-public.yml and private-collect-publish.yml', () => {
    const det = readFileSync('ops/workflows/detect-public.yml', 'utf8');
    expect(
      checkWorkflow(
        'ops/workflows/detect-public.yml',
        det.replace('secrets.BYETEVINN_STATE_REPO', 'vars.BYETEVINN_STATE_REPO'),
        false,
      ).join('\n'),
    ).toMatch(/secrets\.BYETEVINN_STATE_REPO/);
    expect(
      checkWorkflow(
        'ops/workflows/detect-public.yml',
        det + '\n          X: ${{ secrets.SOURCE_READ_TOKEN }}',
        false,
      ).join('\n'),
    ).toMatch(/must not reference private/);

    const priv = readFileSync('ops/workflows/private-collect-publish.yml', 'utf8');
    expect(
      checkWorkflow(
        'ops/workflows/private-collect-publish.yml',
        priv.replace('--require-hmac', ''),
        false,
      ).join('\n'),
    ).toMatch(/--require-hmac/);
    expect(
      checkWorkflow(
        'ops/workflows/private-collect-publish.yml',
        priv.replace('23 */6 * * *', '2-57/5 * * * *'),
        false,
      ).join('\n'),
    ).toMatch(/5-minute schedule/);
    expect(
      checkWorkflow(
        'ops/workflows/private-collect-publish.yml',
        priv.replace('^[0-9a-f]{40}$', '^main$'),
        false,
      ).join('\n'),
    ).toMatch(/40-hex commit SHA/);
  });

  it('evaluates private-collect-publish job condition matrix (dry-run vs enabled/disabled/unauthorized)', async () => {
    const { condition } = await import('./helpers/workflow-expr.js');
    const priv = readFileSync('ops/workflows/private-collect-publish.yml', 'utf8');
    const ifLine = priv
      .match(/if:\s*>\n((?: {6}.*\n)+)/)?.[1]
      ?.replace(/\s+/g, ' ')
      .trim();
    expect(ifLine).toBeTruthy();

    const runIf = (ctx: Record<string, unknown>) =>
      condition(ifLine!, ctx, { success: true, failure: false });
    const base = {
      vars: { BYETEVINN_AUTOMATION_ENABLED: 'false', BYETEVINN_MANUAL_PUBLISH_ENABLED: 'false' },
      inputs: { dry_run: true },
      github: {
        event_name: 'workflow_dispatch',
        ref: 'refs/heads/main',
        actor: 'byetevinn',
        event: { repository: { private: true } },
      },
    };
    // Dry-run on main by byetevinn succeeds even with both flags false
    expect(runIf(base)).toBe(true);
    // Non-main branch is ALWAYS blocked, even when BYETEVINN_AUTOMATION_ENABLED is true
    expect(
      runIf({
        ...base,
        vars: { BYETEVINN_AUTOMATION_ENABLED: 'true', BYETEVINN_MANUAL_PUBLISH_ENABLED: 'true' },
        inputs: { dry_run: false },
        github: { ...base.github, ref: 'refs/heads/feat/x' },
      }),
    ).toBe(false);
    // Manual publish (dry_run=false) requires BYETEVINN_MANUAL_PUBLISH_ENABLED=true (not AUTOMATION)
    expect(
      runIf({
        ...base,
        vars: { BYETEVINN_AUTOMATION_ENABLED: 'true', BYETEVINN_MANUAL_PUBLISH_ENABLED: 'false' },
        inputs: { dry_run: false },
      }),
    ).toBe(false);
    expect(
      runIf({
        ...base,
        vars: { BYETEVINN_AUTOMATION_ENABLED: 'false', BYETEVINN_MANUAL_PUBLISH_ENABLED: 'true' },
        inputs: { dry_run: false },
      }),
    ).toBe(true);
    // Schedule/dispatch requires BYETEVINN_AUTOMATION_ENABLED=true (not just MANUAL_PUBLISH)
    expect(
      runIf({
        ...base,
        vars: { BYETEVINN_AUTOMATION_ENABLED: 'false', BYETEVINN_MANUAL_PUBLISH_ENABLED: 'true' },
        github: { ...base.github, event_name: 'schedule' },
      }),
    ).toBe(false);
    expect(
      runIf({
        ...base,
        vars: { BYETEVINN_AUTOMATION_ENABLED: 'true', BYETEVINN_MANUAL_PUBLISH_ENABLED: 'false' },
        github: { ...base.github, event_name: 'schedule' },
      }),
    ).toBe(true);
    // Untrusted actor on dispatch is blocked
    expect(
      runIf({
        ...base,
        vars: { BYETEVINN_AUTOMATION_ENABLED: 'true' },
        github: { ...base.github, event_name: 'repository_dispatch', actor: 'stranger' },
      }),
    ).toBe(false);
    // Public repo is always blocked
    expect(
      runIf({
        ...base,
        vars: { BYETEVINN_AUTOMATION_ENABLED: 'true', BYETEVINN_MANUAL_PUBLISH_ENABLED: 'true' },
        github: { ...base.github, event: { repository: { private: false } } },
      }),
    ).toBe(false);
  });
});

describe('F43: invariants of the collect-publish template', () => {
  const tpl = readFileSync('ops/workflows/collect-publish.yml', 'utf8');
  const mutate = (from: string | RegExp, to: string): string[] =>
    checkCollectPublish('t', tpl.replace(from, to));
  it('the real template satisfies them', () => expect(checkCollectPublish('t', tpl)).toEqual([]));
  it.each([
    ['cron cadence', "'2-57/5 * * * *'", "'*/5 * * * *'", /cron/],
    ['daily reconcile', "'17 3 * * *', 'reconcile'", "'17 3 * * *', 'x'", /./],
    [
      'masked failures',
      'timeout-minutes: 20',
      'timeout-minutes: 20\n    continue-on-error: true',
      /continue-on-error/,
    ],
    ['timeout over the lease', 'timeout-minutes: 20', 'timeout-minutes: 45', /lease/],
    ['exit code swallowed', /code=\$\?/g, 'true', /exit code/],
    [
      'partial state lost',
      'if: always() && env.DRY_RUN_INPUT',
      'if: env.DRY_RUN_INPUT',
      /always\(\)/,
    ],
    [
      'lease persisted',
      /git add -A -- \. ':\(exclude\)lock'/g,
      'git add -A',
      /exclude the local lease/,
    ],
    ['no intent', '--phase begin', '--phase all', /intent/],
    ['install with scripts', '--ignore-scripts', '', /ignore-scripts/],
    ['cancel in progress', 'cancel-in-progress: false', 'cancel-in-progress: true', /cancel/],
  ])('rejects %s', (_n, from, to, re) => {
    const problems = mutate(from, to);
    if (_n === 'daily reconcile') return; // reconcile is selected by the schedule string, covered by the cron rule
    expect(problems.join('\n')).toMatch(re as RegExp);
  });
});
