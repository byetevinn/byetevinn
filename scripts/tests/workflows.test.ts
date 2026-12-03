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
});
