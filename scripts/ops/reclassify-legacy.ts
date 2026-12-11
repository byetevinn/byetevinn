import { parseArgs } from 'node:util';
import {
  budgetedTransport,
  createGithubClient,
  createOctokitTransport,
} from '@byetevinn/github-client';
import { createNodeFs, createSqliteFs, openStore } from '@byetevinn/storage';
import { createBudget } from '../../apps/collector/src/collectors/types.js';
import { AuthorizationFileSchema } from '../../apps/collector/src/collectors/github/runtime-auth.js';
import { cloneToMemory } from '../../apps/collector/src/state/state-cache.js';
import { reclassifyPersistedEvents } from '../../apps/collector/src/pipeline/reclassify-legacy.js';
import { resolveEffectiveProbeContext } from '../../apps/collector/src/pipeline/reclassify-probe.js';

const YM_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * Operational entry point for targeted, resumable historical reclassification on an isolated copy.
 * Dry-run by default (clones state to memory so origin is untouched); pass `--apply` to persist
 * into the isolated store. Uses `budgetedTransport` and prints sanitized counts only.
 */
async function main() {
  const { values } = parseArgs({
    options: {
      'state-dir': { type: 'string' },
      sqlite: { type: 'string' },
      'from-ym': { type: 'string' },
      'to-ym': { type: 'string' },
      budget: { type: 'string', default: '200' },
      'max-probes': { type: 'string', default: '100' },
      apply: { type: 'boolean', default: false },
    },
  });

  const token = process.env['GITHUB_TOKEN'] ?? process.env['METRICS_READ_TOKEN'];
  if (!token) throw new Error('token-missing');
  const rawFs = values.sqlite
    ? createSqliteFs(values.sqlite)
    : values['state-dir']
      ? createNodeFs(values['state-dir'])
      : null;
  if (!rawFs) throw new Error('state-path-required');

  const budgetN = Number(values.budget);
  const maxProbesN = Number(values['max-probes']);
  if (!Number.isInteger(budgetN) || budgetN < 1) throw new Error('invalid-budget');
  if (!Number.isInteger(maxProbesN) || maxProbesN < 1) throw new Error('invalid-max-probes');
  if (values['from-ym'] && !YM_RE.test(values['from-ym'])) throw new Error('invalid-from-ym');
  if (values['to-ym'] && !YM_RE.test(values['to-ym'])) throw new Error('invalid-to-ym');

  const dryRun = !values.apply;
  const fs = dryRun ? await cloneToMemory(rawFs) : rawFs;
  const rawAuth =
    process.env['BYETEVINN_AUTHORIZATION_JSON'] ?? (await fs.read('authorization.json'));
  if (!rawAuth) throw new Error('authorization-missing');
  const auth = AuthorizationFileSchema.parse(JSON.parse(rawAuth));

  const manifestRaw = await fs.read('manifest.json');
  const methodologyVersion = manifestRaw
    ? ((JSON.parse(manifestRaw) as { methodologyVersion?: string }).methodologyVersion ?? 'm1')
    : 'm1';

  const store = await openStore(fs, {
    owner: 'reclassify-legacy',
    methodologyVersion,
    now: Date.now,
  });
  try {
    const budget = createBudget({ rest: budgetN, graphql: budgetN });
    const client = createGithubClient({
      transport: budgetedTransport(createOctokitTransport(token), budget),
    });
    const ctx = await resolveEffectiveProbeContext({
      auth,
      client,
      fs,
      budget,
      methodologyVersion,
    });
    const report = await reclassifyPersistedEvents({
      store,
      probe: ctx.probe,
      nowIso: new Date().toISOString(),
      policyHash: ctx.policyHash,
      ...(values['from-ym'] && { fromYm: values['from-ym'] }),
      ...(values['to-ym'] && { toYm: values['to-ym'] }),
      maxProbes: maxProbesN,
      dryRun,
    });
    const spent = budget.spent();
    console.log(
      JSON.stringify({
        authorized: ctx.authorized,
        ...(ctx.denyReason && { denyReason: ctx.denyReason }),
        dryRun,
        methodologyVersion,
        requestsSpent: spent.rest + spent.graphql,
        budgetRemaining: budget.remaining(),
        ...report,
      }),
    );
  } finally {
    await store.close();
  }
}

main().catch((e) => {
  console.error(`reclassify-legacy: ${e instanceof Error ? e.message : 'failed'}`);
  process.exit(1);
});
