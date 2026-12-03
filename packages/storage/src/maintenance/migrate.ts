import { STORAGE_SCHEMA_VERSION, StateError } from '../persistence/types.js';

/** `from -> from + 1` steps over the raw (pre-validation) manifest. Add one per schema bump. */
export const MIGRATIONS: Record<number, (raw: Record<string, unknown>) => Record<string, unknown>> =
  {
    0: (raw) => ({ ...raw, schemaVersion: 1, retainedFrom: raw['retainedFrom'] ?? null }),
  };

export function migrateManifest(raw: unknown): { manifest: unknown; migrated: boolean } {
  if (typeof raw !== 'object' || raw === null) throw new StateError('MANIFEST_INVALID');
  let current = raw as Record<string, unknown>;
  let version = current['schemaVersion'];
  if (typeof version !== 'number' || !Number.isInteger(version))
    throw new StateError('MANIFEST_INVALID');
  if (version > STORAGE_SCHEMA_VERSION) throw new StateError('SCHEMA_UNSUPPORTED');
  const start = version;
  while (version < STORAGE_SCHEMA_VERSION) {
    const step = MIGRATIONS[version];
    if (!step) throw new StateError('SCHEMA_UNSUPPORTED', 'no migration path');
    current = step(current);
    version++;
  }
  return { manifest: current, migrated: version !== start };
}
