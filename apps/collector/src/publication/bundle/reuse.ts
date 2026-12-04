import { PublicDatasetSchema } from '@byetevinn/contracts';
import { RENDERER_VERSION, type Reuse } from '@byetevinn/svg-renderer';
import { PublicManifestSchema, sha256Hex } from './manifest.js';
import { PublicStatusSchema } from './status.js';

/**
 * Builds the reusable view of what the remote holds. Anything that cannot be proven intact is
 * excluded: a corrupt or missing image is re-rendered even when its semantic inputs are equal, and a
 * previous publication from another renderer version, an invalidated one, or without a verifiable
 * manifest yields no reuse at all (full render).
 */
export function reuseFromRemote(remote: ReadonlyMap<string, string>): Reuse | undefined {
  try {
    const manifest = PublicManifestSchema.parse(JSON.parse(remote.get('data/manifest.json')!));
    const status = PublicStatusSchema.parse(JSON.parse(remote.get('data/status.json')!));
    if (status.invalidated || manifest.rendererVersion !== RENDERER_VERSION) return undefined;
    const files = new Map<string, string>();
    for (const [p, meta] of Object.entries(manifest.files)) {
      const c = remote.get(p);
      if (c !== undefined && sha256Hex(c) === meta.sha256 && Buffer.byteLength(c) === meta.bytes)
        files.set(p, c);
    }
    const raw = files.get('data/approved.json');
    if (raw === undefined || sha256Hex(raw) !== status.snapshotSha256) return undefined;
    const previous = PublicDatasetSchema.parse(JSON.parse(raw));
    return { previous, files };
  } catch {
    return undefined;
  }
}
