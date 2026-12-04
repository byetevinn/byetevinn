import { PublicDatasetSchema } from '@byetevinn/contracts';
import { canonicalJson, findSensitiveStrings, isApprovedDataset } from '@byetevinn/privacy';
import {
  assertSafeSvg,
  renderIncremental,
  RENDERER_VERSION,
  type Reuse,
} from '@byetevinn/svg-renderer';
import { buildManifest, sha256Hex, verifyManifest } from './manifest.js';
import { PublicStatusSchema, buildStatus, type PublicStatus } from './status.js';

export class BundleError extends Error {
  constructor(readonly code: string) {
    super(`public bundle refused [${code}]`);
    this.name = 'BundleError';
  }
}

export interface BuildInput {
  /** Must come from the privacy gate (or `loadSealedDataset`): candidates are never published. */
  approved: unknown;
  /** Previous public status, if any: keeps `lastPublicationAt` stable when nothing changed. */
  previousStatus?: PublicStatus | null;
  /** Previous snapshot hash, to know whether content changed. */
  previousSnapshotSha256?: string | null;
  nowIso: string;
  /** Verified files of the previous publication: images whose inputs did not change are reused, not re-rendered. */
  reuse?: Reuse;
}

export interface Bundle {
  /** Effective work of the SVG stage (for measurement and tests). */
  render?: { rendered: number; reused: number };
  files: Map<string, string>;
  snapshotSha256: string;
  status: PublicStatus;
}

/**
 * Staging: dataset, SVGs, status and manifest generated from ONE approved snapshot, then validated as
 * a set (privacy scan, SVG safety, schema, manifest vs. files). Synthetic data is refused here: this
 * is the publication route, previews have their own isolated one. Nothing is written by this function.
 */
export function buildPublicBundle(i: BuildInput): Bundle {
  if (!isApprovedDataset(i.approved)) throw new BundleError('not-approved');
  const d = PublicDatasetSchema.parse(i.approved);
  if (d.synthetic) throw new BundleError('synthetic-refused');

  const dataset = canonicalJson(d) + '\n';
  const snapshotSha256 = sha256Hex(dataset);
  const content = new Map<string, string>([['data/approved.json', dataset]]);
  const inc = renderIncremental(i.approved, { preview: false }, i.reuse);
  for (const r of inc.items) content.set(r.path.replace(/^generated\//, ''), r.svg);

  const manifest = buildManifest(content, snapshotSha256, d.methodologyVersion, RENDERER_VERSION);
  const changed = i.previousSnapshotSha256 !== snapshotSha256;
  const lastPublicationAt = changed ? i.nowIso : (i.previousStatus?.lastPublicationAt ?? i.nowIso);
  const status = buildStatus(d, snapshotSha256, lastPublicationAt);

  const files = new Map(content);
  files.set('data/manifest.json', canonicalJson(manifest) + '\n');
  files.set('data/status.json', canonicalJson(status) + '\n');
  validateBundle(files);
  return {
    files,
    snapshotSha256,
    status,
    render: { rendered: inc.rendered, reused: inc.reused },
  };
}

/** Whole-set validation, reusable by consumers and by the recovery path. Throws on any problem. */
export function validateBundle(files: ReadonlyMap<string, string>): void {
  const problems = verifyManifest(files.get('data/manifest.json'), (p) => files.get(p), [
    ...files.keys(),
  ]);
  if (problems.length > 0) throw new BundleError(problems[0]!);
  const dataset = files.get('data/approved.json');
  const statusRaw = files.get('data/status.json');
  if (statusRaw === undefined) throw new BundleError('missing-file');
  const inv = PublicStatusSchema.safeParse(JSON.parse(statusRaw));
  if (inv.success && inv.data.invalidated) {
    // Withdrawal bundle: only the two control files, an empty manifest, no data and no images.
    if (
      files.size !== 2 ||
      Object.keys(JSON.parse(files.get('data/manifest.json')!).files).length > 0
    )
      throw new BundleError('invalidation-not-minimal');
    return;
  }
  if (dataset === undefined) throw new BundleError('missing-file');
  const parsed = PublicDatasetSchema.safeParse(JSON.parse(dataset));
  if (!parsed.success || parsed.data.synthetic) throw new BundleError('dataset-invalid');
  const status = PublicStatusSchema.safeParse(JSON.parse(statusRaw));
  if (!status.success || status.data.snapshotSha256 !== sha256Hex(dataset))
    throw new BundleError('status-mismatch');
  // SVGs are checked structurally (element text, attributes, metadata; their xmlns is the only URL
  // allowed). Manifest and status are strict schemas of hashes, timestamps and enums, whose integrity
  // hashes would otherwise match the commit-SHA pattern. The dataset gets the raw sensitive scan.
  for (const [path, text] of files) if (path.endsWith('.svg')) assertSafeSvg(text);
  if (findSensitiveStrings(JSON.parse(dataset)).length > 0)
    throw new BundleError('sensitive-content');
}
