import type { StateFs } from '../filesystem/fs.js';
import { assertFenced } from './backup.js';
import { partitionPath } from '../persistence/partitions.js';
import { commitFiles, type TxnFiles } from '../transactions/txn.js';
import type { Store } from '../persistence/store.js';
import { StateError } from '../persistence/types.js';

/** Drops whole monthly partitions older than `cutoffYm` (`YYYY-MM`) in one commit; recorded in the manifest. */
export async function applyRetention(
  fs: StateFs,
  store: Store,
  cutoffYm: string,
): Promise<string[]> {
  assertFenced(fs);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(cutoffYm))
    throw new StateError('INVALID_INPUT', 'retention cutoff');
  const manifest = store.manifest();
  const drop = Object.keys(manifest.partitions)
    .filter((ym) => ym < cutoffYm)
    .sort();
  if (drop.length === 0) return [];
  const partitions = Object.fromEntries(
    Object.entries(manifest.partitions).filter(([ym]) => ym >= cutoffYm),
  );
  const next = {
    ...manifest,
    generation: manifest.generation + 1,
    partitions,
    retainedFrom: cutoffYm,
  };
  const files: TxnFiles = [
    ...drop.map((ym): [string, null] => [partitionPath(ym), null]),
    ['manifest.json', JSON.stringify(next)],
  ];
  await commitFiles(fs, files);
  return drop;
}
