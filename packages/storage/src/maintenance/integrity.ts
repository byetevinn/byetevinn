import type { StateFs } from '../filesystem/fs.js';
import { loadPartition } from '../persistence/partitions.js';
import type { Store } from '../persistence/store.js';
import { StateError } from '../persistence/types.js';

export interface IntegrityReport {
  ok: boolean;
  problems: string[];
}

/** Hash/count of every partition against the manifest, orphan partitions and cross-partition duplicate ids. */
export async function verifyIntegrity(fs: StateFs, store: Store): Promise<IntegrityReport> {
  const manifest = store.manifest();
  const problems: string[] = [];
  const seen = new Map<string, string>();
  for (const ym of Object.keys(manifest.partitions).sort()) {
    try {
      const part = await loadPartition(fs, manifest, ym);
      for (const e of part.events) {
        const other = seen.get(e.id);
        if (other !== undefined) problems.push(`duplicate id across partitions ${other} and ${ym}`);
        seen.set(e.id, ym);
        if (e.occurredAt.slice(0, 7) !== ym) problems.push(`event in wrong partition ${ym}`);
      }
    } catch (e) {
      problems.push(e instanceof StateError ? e.message : 'partition unreadable');
    }
  }
  for (const year of await fs.list('events')) {
    for (const file of await fs.list(`events/${year}`)) {
      const ym = `${year}-${file.replace('.json', '')}`;
      if (!manifest.partitions[ym]) problems.push(`orphan partition ${ym}`);
    }
  }
  return { ok: problems.length === 0, problems };
}
