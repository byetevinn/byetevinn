export interface GateInput {
  isDraft: boolean;
  classifyResult: string;
  profile: string;
  checkResult: string;
  e2eResult: string;
  runE2e: boolean;
  headSha: string;
  baseSha: string;
  isExternalPr?: boolean;
}

export interface GateOutcome {
  ok: boolean;
  reasons: string[];
  summaryMarkdown: string;
}

const VALID_PROFILES = new Set(['FAST', 'STANDARD', 'FULL']);
const SHA_RE = /^[0-9a-f]{40}$/i;

/**
 * Fail-closed CI gate evaluator (DEV-05 / DEV-15).
 * Rejects drafts, missing/failed/cancelled/skipped required jobs, and invalid profiles or SHAs.
 */
export function evaluateGate(input: GateInput): GateOutcome {
  const reasons: string[] = [];

  if (input.isDraft) {
    reasons.push('draft PR cannot pass merge gate');
  }
  if (!SHA_RE.test(input.headSha)) {
    reasons.push(`invalid or missing HEAD SHA: "${input.headSha}"`);
  }
  if (input.classifyResult !== 'success') {
    reasons.push(`classify job did not succeed (${input.classifyResult || 'missing'})`);
  }
  if (!VALID_PROFILES.has(input.profile)) {
    reasons.push(`invalid or missing classification profile (${input.profile || 'missing'})`);
  }
  if (input.checkResult !== 'success') {
    reasons.push(`check job did not succeed (${input.checkResult || 'missing'})`);
  }

  const e2eRequired = input.runE2e || input.profile === 'FULL';
  if (e2eRequired) {
    if (input.e2eResult !== 'success') {
      reasons.push(`required e2e job did not succeed (${input.e2eResult || 'missing'})`);
    }
  } else if (input.e2eResult === 'failure' || input.e2eResult === 'cancelled') {
    reasons.push(`e2e job failed or was cancelled (${input.e2eResult})`);
  }

  const ok = reasons.length === 0;
  const summaryMarkdown = [
    `### CI Gate (${ok ? 'PASS' : 'FAIL'})`,
    `- **Profile**: \`${input.profile || 'UNKNOWN'}\` (draft: \`${String(input.isDraft)}\`, external: \`${String(Boolean(input.isExternalPr))}\`)`,
    `- **HEAD**: \`${input.headSha || 'none'}\``,
    `- **BASE**: \`${input.baseSha || 'none'}\``,
    `- **Jobs**: classify=\`${input.classifyResult}\`, check=\`${input.checkResult}\`, e2e=\`${input.e2eResult}\` (required=\`${String(e2eRequired)}\`)`,
    ...(reasons.length > 0 ? [`- **Blocking reasons**: ${reasons.join('; ')}`] : []),
  ].join('\n');

  return { ok, reasons, summaryMarkdown };
}
