import { appendFileSync } from 'node:fs';
import { evaluateGate } from '../lib/ci-gate.ts';

const outcome = evaluateGate({
  isDraft: process.env['IS_DRAFT'] === 'true',
  classifyResult: process.env['CLS_RESULT'] ?? '',
  profile: process.env['CLS_PROFILE'] ?? '',
  checkResult: process.env['CHECK_RESULT'] ?? '',
  e2eResult: process.env['E2E_RESULT'] ?? '',
  runE2e: process.env['RUN_E2E'] === 'true',
  headSha: process.env['HEAD_SHA'] ?? '',
  baseSha: process.env['BASE_SHA'] ?? '',
  isExternalPr: process.env['IS_EXTERNAL_PR'] === 'true',
});

const summaryPath = process.env['GITHUB_STEP_SUMMARY'];
if (summaryPath) {
  appendFileSync(summaryPath, `${outcome.summaryMarkdown}\n`, 'utf8');
}

console.log(JSON.stringify({ ok: outcome.ok, reasons: outcome.reasons }));
if (!outcome.ok) {
  process.exit(1);
}
