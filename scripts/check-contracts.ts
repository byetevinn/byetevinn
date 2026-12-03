import { PublicDatasetSchema, METRIC_IDS, METRICS } from '@byetevinn/contracts';
import { syntheticDataset } from '@byetevinn/contracts/fixtures';
import { publishDataset } from '@byetevinn/privacy';

/** Contract sanity: fixture is valid, passes the gate, and the catalog is consistent. */
export function checkContracts(): string[] {
  const problems: string[] = [];
  if (!PublicDatasetSchema.safeParse(syntheticDataset()).success)
    problems.push('synthetic fixture invalid');
  try {
    publishDataset(
      syntheticDataset(),
      { authorized: true, allowSynthetic: true },
      { previous: 'first-publication' },
    );
  } catch {
    problems.push('synthetic fixture rejected by the gate');
  }
  if (new Set(METRIC_IDS).size !== METRIC_IDS.length) problems.push('duplicate metric ids');
  for (const id of METRIC_IDS) if (!METRICS[id]) problems.push(`metric without kind: ${id}`);
  return problems;
}

if (process.argv[1]?.endsWith('check-contracts.ts')) {
  const problems = checkContracts();
  if (problems.length > 0) {
    console.error(problems.join('\n'));
    process.exit(1);
  }
  console.log('check:contracts OK');
}
