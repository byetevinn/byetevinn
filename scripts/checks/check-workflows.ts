import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { checkCollectPublish } from './workflow-invariants.js';

const ACTIVE_DIR = '.github/workflows';
const TEMPLATE_DIR = 'ops/workflows';
const UNSAFE_EXPR = /\$\{\{[^}]*(inputs\.|github\.event\.|github\.head_ref)[^}]*\}\}/;

/** Lines that belong to a `run:` script (single line or block scalar). */
function runLines(lines: readonly string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^(\s*)-?\s*run:\s*(.*)$/.exec(lines[i]!);
    if (!m) continue;
    // Column of the `run:` key itself: sibling keys (env:, with:) share it and end the script.
    const indent = m[1]!.length + (/^\s*-\s/.test(lines[i]!) ? 2 : 0);
    if (m[2] && !/^[|>][+-]?\s*$/.test(m[2])) out.push(m[2]);
    else
      for (let j = i + 1; j < lines.length; j++) {
        const l = lines[j]!;
        if (l.trim() !== '' && l.length - l.trimStart().length <= indent) break;
        out.push(l);
      }
  }
  return out;
}

/**
 * Static safety rules for a workflow file. Returns human-readable problems (empty = ok).
 * `active` files live in `.github/workflows` (really executed); templates live in `ops/workflows`.
 */
export function checkWorkflow(name: string, text: string, active: boolean): string[] {
  const problems: string[] = [];
  const lines = text.split('\n');
  const bad = (msg: string): number => problems.push(`${name}: ${msg}`);

  for (const l of lines) {
    const m = /^\s*-?\s*uses:\s*([^\s#]+)/.exec(l);
    if (m && !m[1]!.startsWith('./') && !/@[0-9a-f]{40}$/.test(m[1]!))
      bad(`action not pinned to a full commit SHA (${m[1]})`);
  }
  if (!/^permissions:/m.test(text)) bad('missing top-level `permissions`');
  if (/^\s*pull_request_target\s*:/m.test(text)) bad('pull_request_target is forbidden');
  if (runLines(lines).some((l) => UNSAFE_EXPR.test(l)))
    bad('untrusted expression interpolated in `run` (pass it through `env` and validate)');
  const usesSecrets = /secrets\.(?!GITHUB_TOKEN\b)/.test(text);
  if (/^\s*pull_request\s*:/m.test(text) && usesSecrets)
    bad('secrets in a workflow triggered by pull_request');
  if (/^\s*cancel-in-progress:\s*true/m.test(text) && usesSecrets)
    bad('privileged workflow must not cancel in-progress runs');
  if (usesSecrets && !/BYETEVINN_[A-Z_]+_ENABLED/.test(text))
    bad('privileged workflow lacks an explicit enablement guard (BYETEVINN_*_ENABLED)');
  const isGuardedPublicWorkflow =
    (name === '.github/workflows/ci.yml' && !usesSecrets) ||
    (name === '.github/workflows/detect-public.yml' &&
      /vars\.BYETEVINN_DETECT_ENABLED\s*==\s*'true'/.test(text) &&
      /github\.repository\s*==\s*'byetevinn\/byetevinn'/.test(text)) ||
    (name === '.github/workflows/deploy-pages.yml' &&
      /vars\.BYETEVINN_PAGES_ENABLED\s*==\s*'true'/.test(text) &&
      /github\.repository\s*==\s*'byetevinn\/byetevinn'/.test(text));
  const isFreePrivateTemplate = name.endsWith('/private-collect-publish.yml');
  if (usesSecrets && !/^\s*environment:/m.test(text) && !isFreePrivateTemplate)
    bad('privileged workflow must run in a protected `environment`');
  if (active && (usesSecrets || /^\s*schedule\s*:/m.test(text)) && !isGuardedPublicWorkflow)
    bad('scheduled or secret-using workflows must stay in ops/workflows until authorized');
  if (/echo\s+.*\$\{\{\s*secrets\./.test(text)) bad('secret printed to the log');
  if (name.endsWith('/detect-public.yml')) {
    if (/vars\.BYETEVINN_STATE_REPO/.test(text))
      bad('private state locator must be in secrets.BYETEVINN_STATE_REPO, never vars');
    if (
      /(SOURCE_READ_TOKEN|STATE_REPO_TOKEN|PUBLISH_TOKEN|PUBLICATION_SEAL_KEY|BYETEVINN_AUTHORIZATION_JSON)/.test(
        text,
      )
    )
      bad('public detector must not reference private read, state, or publish secrets');
    if (!/actions\/cache\/save@/.test(text) || !/always\(\)/.test(text))
      bad(
        'public detector must persist ETag cache explicitly with actions/cache/save and always()',
      );
  }
  if (isFreePrivateTemplate) {
    if (!/github\.event\.repository\.private\s*==\s*true/.test(text))
      bad('private receptor must enforce github.event.repository.private == true');
    if (!/github\.ref\s*==\s*'refs\/heads\/main'/.test(text))
      bad('private receptor must restrict execution to refs/heads/main');
    if (!/BYETEVINN_MANUAL_PUBLISH_ENABLED/.test(text))
      bad('private receptor must separate BYETEVINN_MANUAL_PUBLISH_ENABLED from schedule/dispatch');
    if (!/verify-signal\.ts.*--require-hmac/.test(text))
      bad('private receptor must verify opaque dispatch signals with --require-hmac');
    if (/2-57\/5/.test(text))
      bad('private receptor must not run an unconditional 5-minute schedule');
    if (/BYETEVINN_CODE_SHA\s*\|\|\s*'main'/.test(text) || !/\^\[0-9a-f\]\{40\}\$/.test(text))
      bad('private receptor must pin BYETEVINN_CODE_SHA to an immutable 40-hex commit SHA');
  }
  return problems;
}

export function checkAllWorkflows(root: string): string[] {
  const out: string[] = [];
  for (const [dir, active] of [
    [ACTIVE_DIR, true],
    [TEMPLATE_DIR, false],
  ] as const) {
    const abs = join(root, dir);
    if (!existsSync(abs)) continue;
    for (const f of readdirSync(abs).filter((n) => /\.ya?ml$/.test(n))) {
      const text = readFileSync(join(abs, f), 'utf8');
      out.push(...checkWorkflow(`${dir}/${f}`, text, active));
      if (f === 'collect-publish.yml') out.push(...checkCollectPublish(`${dir}/${f}`, text));
    }
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const problems = checkAllWorkflows(resolve('.'));
  if (problems.length > 0) {
    for (const p of problems) console.error(p);
    process.exit(1);
  }
  console.log('check:workflows OK');
}
