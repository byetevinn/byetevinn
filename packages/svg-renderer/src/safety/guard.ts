import { createHash } from 'node:crypto';
import { PublicDatasetSchema, type PublicDataset } from '@byetevinn/contracts';
import { findSensitiveStrings, isApprovedDataset } from '@byetevinn/privacy';
import { z } from 'zod';

export type RenderErrorCode =
  | 'DATASET_INVALID'
  | 'SENSITIVE_INPUT'
  | 'UNSAFE_SVG'
  | 'NOT_PREVIEW'
  | 'NOT_APPROVED'
  | 'DATASET_TAMPERED';

export class RenderError extends Error {
  constructor(readonly code: RenderErrorCode) {
    super(`svg renderer refused [${code}]`);
    this.name = 'RenderError';
  }
}

const HexHash = z.string().regex(/^[0-9a-f]{64}$/);
const HashesSchema = z.object({
  metrics: HexHash,
  coverage: HexHash,
  methodology: HexHash,
  authorization: HexHash,
  content: HexHash,
});

export type ApprovedHashes = z.infer<typeof HashesSchema>;

export interface PrepareOptions {
  preview: boolean;
  /** Content hashes from `published/hashes.json` when rendering a persisted approved snapshot. */
  hashes?: ApprovedHashes;
}

function canonicalJson(value: unknown): string {
  const sort = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(sort)
      : v !== null && typeof v === 'object'
        ? Object.fromEntries(
            Object.entries(v as Record<string, unknown>)
              .filter(([, x]) => x !== undefined)
              .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
              .map(([k, x]) => [k, sort(x)]),
          )
        : v;
  return JSON.stringify(sort(value));
}

const sha = (v: unknown): string => createHash('sha256').update(canonicalJson(v)).digest('hex');

function verifyHashes(d: PublicDataset, rawHashes: unknown): void {
  const parsed = HashesSchema.safeParse(rawHashes);
  if (!parsed.success) throw new RenderError('DATASET_TAMPERED');
  const h = parsed.data;
  const metrics = sha({ periods: d.periods, records: d.records, languages: d.languages });
  const coverage = sha(d.coverage);
  const methodology = sha({
    schemaVersion: d.schemaVersion,
    methodologyVersion: d.methodologyVersion,
    tz: d.displayTimezone,
    dataScope: d.dataScope,
    granularity: d.granularity,
  });
  if (h.metrics !== metrics || h.coverage !== coverage || h.methodology !== methodology) {
    throw new RenderError('DATASET_TAMPERED');
  }
}

/**
 * Boundary validation: the renderer never trusts a TypeScript brand or plain Zod shape alone.
 * Synthetic data is only accepted in `preview: true`; real data (`preview: false`) must come
 * directly from `publishDataset` (`isApprovedDataset`) or carry matching integrity hashes from
 * the approved publication boundary.
 */
export function prepare(input: unknown, opts: PrepareOptions): PublicDataset {
  const parsed = PublicDatasetSchema.safeParse(input);
  if (!parsed.success) throw new RenderError('DATASET_INVALID');
  if (findSensitiveStrings(input).length > 0) throw new RenderError('SENSITIVE_INPUT');
  if (parsed.data.synthetic !== opts.preview) throw new RenderError('NOT_PREVIEW');
  if (!opts.preview) {
    if (opts.hashes !== undefined) verifyHashes(parsed.data, opts.hashes);
    else if (!isApprovedDataset(input)) throw new RenderError('NOT_APPROVED');
  }
  return parsed.data;
}

const TAG = /<(\/?)([A-Za-z][\w:-]*)([^>]*?)(\/?)>/g;
const BARE_AMP = /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/;

/** Strict XML well-formedness check (balanced tags, no bare `<` or `&`) used by tests and output guard. */
export function isWellFormed(svg: string): boolean {
  const body = svg
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\?xml[^>]*\?>/, '')
    .trim();
  if (!body.startsWith('<svg')) return false;
  const stack: string[] = [];
  let last = 0;
  for (const m of body.matchAll(TAG)) {
    const between = body.slice(last, m.index);
    if (between.includes('<') || BARE_AMP.test(between)) return false;
    const attrs = m[3] ?? '';
    if (BARE_AMP.test(attrs)) return false;
    last = (m.index ?? 0) + m[0].length;
    if (m[4] === '/') continue;
    if (m[1] === '/') {
      if (stack.pop() !== m[2]) return false;
    } else stack.push(m[2]!);
  }
  const tail = body.slice(last);
  return stack.length === 0 && !tail.includes('<') && tail.trim() === '';
}

const XMLNS = 'xmlns="http://www.w3.org/2000/svg"';

/** Scans element text, every attribute value and metadata separately (the xmlns declaration is the only URL allowed). */
function hasSensitive(svg: string): boolean {
  const stripped = svg.replace(XMLNS, '');
  const texts = stripped.replace(/<[^>]+>/g, '\n').split('\n');
  const attrs = [...stripped.matchAll(/="([^"]*)"/g)].map((m) => m[1]!);
  return [...texts, ...attrs].some(
    (v) => v.trim() !== '' && findSensitiveStrings(v.trim()).length > 0,
  );
}

/**
 * Output guard: no scripts, event handlers, foreign objects, external or script URLs, and none of the
 * sensitive patterns (tokens, URLs, SHAs, paths, e-mails) inside element text, attributes or metadata.
 */
export function assertSafeSvg(svg: string): string {
  const bad =
    /<script|<foreignObject|<iframe|<image|\son\w+\s*=|javascript:|data:text\/html|(?:href|src)\s*=\s*["'](?!#)/i.test(
      svg,
    ) ||
    /@import|url\(\s*["']?(?!#)/i.test(svg) ||
    !isWellFormed(svg) ||
    hasSensitive(svg);
  if (bad) throw new RenderError('UNSAFE_SVG');
  return svg;
}
