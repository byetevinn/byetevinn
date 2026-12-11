import { parseArgs } from 'node:util';
import { createGithubClient, createOctokitTransport } from '@byetevinn/github-client';
import { createNodeFs, createSqliteFs, openStore } from '@byetevinn/storage';
import { createBudget } from '../../apps/collector/src/collectors/types.js';
import { AuthorizationFileSchema } from '../../apps/collector/src/collectors/github/runtime-auth.js';
import {
  hashPolicyContext,
  reclassifyPersistedEvents,
} from '../../apps/collector/src/pipeline/reclassify-legacy.js';
import { createLiveProvenanceProbe } from '../../apps/collector/src/pipeline/reclassify-probe.js';

/**
 * Operational entry point for targeted, resumable historical reclassification on an isolated copy.
 * Dry-run by default; pass `--apply` to persist into the isolated store. Prints sanitized counts only.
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
  const fs = values.sqlite
    ? createSqliteFs(values.sqlite)
    : values['state-dir']
      ? createNodeFs(values['state-dir'])
      : null;
  if (!fs) throw new Error('state-path-required');

  const rawAuth =
    process.env['BYETEVINN_AUTHORIZATION_JSON'] ?? (await fs.read('authorization.json'));
  if (!rawAuth) throw new Error('authorization-missing');
  const auth = AuthorizationFileSchema.parse(JSON.parse(rawAuth));

  const store = await openStore(fs, {
    owner: 'reclassify-legacy',
    methodologyVersion: 'm1',
    now: Date.now,
  });
  try {
    const invRaw = await fs.read('inventory/latest.json');
    const inventory: Parameters<typeof createLiveProvenanceProbe>[0]['inventory'] = invRaw
      ? (JSON.parse(invRaw) as Parameters<typeof createLiveProvenanceProbe>[0]['inventory'])
      : [];
    const budgetN = Number(values.budget);
    const budget = createBudget({ rest: budgetN, graphql: budgetN });
    const client = createGithubClient({ transport: createOctokitTransport(token) });
    const probe = createLiveProvenanceProbe({ auth, client, inventory, budget });
    const report = await reclassifyPersistedEvents({
      store,
      probe,
      nowIso: new Date().toISOString(),
      policyHash: hashPolicyContext({
        purpose: auth.purpose,
        discloseAccountAggregates: auth.discloseAccountAggregates,
        discloseOwnPrivateAggregates: auth.discloseOwnPrivateAggregates,
        authorizedOrgs: auth.authorizedOrgs,
      }),
      ...(values['from-ym'] && { fromYm: values['from-ym'] }),
      ...(values['to-ym'] && { toYm: values['to-ym'] }),
      maxProbes: Number(values['max-probes']),
      dryRun: !values.apply,
    });
    console.log(JSON.stringify(report));
  } finally {
    await store.close();
  }
}

main().catch((e) => {
  console.error(`reclassify-legacy: ${e instanceof Error ? e.message : 'failed'}`);
  process.exit(1);
});
