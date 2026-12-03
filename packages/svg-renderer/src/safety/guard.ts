import { DOMParser } from '@xmldom/xmldom';
import { PublicDatasetSchema, type PublicDataset } from '@byetevinn/contracts';
import { findSensitiveStrings, isApprovedDataset } from '@byetevinn/privacy';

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

export interface PrepareOptions {
  preview: boolean;
}

/**
 * Boundary validation: the renderer never trusts a TypeScript brand, a cast or a plain Zod shape.
 * Synthetic data is only accepted in `preview: true`. Real data (`preview: false`) must be an
 * `ApprovedDataset` whose approval is still valid: produced by `publishDataset`, or re-admitted from
 * storage by `loadSealedDataset` (integrity digest + provenance seal checked with a trusted key),
 * and not modified afterwards. Hashes supplied by a caller are not accepted as authorization.
 */
export function prepare(input: unknown, opts: PrepareOptions): PublicDataset {
  const parsed = PublicDatasetSchema.safeParse(input);
  if (!parsed.success) throw new RenderError('DATASET_INVALID');
  if (findSensitiveStrings(input).length > 0) throw new RenderError('SENSITIVE_INPUT');
  if (parsed.data.synthetic !== opts.preview) throw new RenderError('NOT_PREVIEW');
  if (!opts.preview && !isApprovedDataset(input)) throw new RenderError('NOT_APPROVED');
  return parsed.data;
}

/** DTDs and entity declarations are refused before parsing: no external entities, no expansion. */
const DTD = /<!DOCTYPE|<!ENTITY|<!ELEMENT|<!ATTLIST|<\?xml-stylesheet/i;
const FORBIDDEN_ELEMENTS = new Set([
  'script',
  'foreignobject',
  'iframe',
  'image',
  'use',
  'animate',
  'set',
]);
/** `animate`/`set` may target href/on* attributes; the renderer emits only animateTransform/opacity. */
const ALLOWED_ANIMATION = new Set(['animatetransform']);

interface XmlNode {
  nodeType: number;
  nodeName: string;
  attributes?: ArrayLike<{ name: string; value: string }>;
  childNodes?: ArrayLike<XmlNode>;
}

function safeTree(node: XmlNode): boolean {
  if (node.nodeType === 1) {
    const name = node.nodeName.toLowerCase().replace(/^.*:/, '');
    if (FORBIDDEN_ELEMENTS.has(name) && !ALLOWED_ANIMATION.has(name)) return false;
    for (const a of Array.from(node.attributes ?? [])) {
      const n = a.name.toLowerCase();
      if (n.startsWith('on') || /^(xlink:)?href$/.test(n) || n === 'src') {
        if (!a.value.startsWith('#')) return false;
      }
    }
  }
  return Array.from(node.childNodes ?? []).every(safeTree);
}

/**
 * Real XML parse (xmldom): any warning, error or fatal error rejects the document. DTD and entity
 * declarations are refused outright, nothing is fetched from the network, and the resulting tree
 * must have an `svg` root and contain no forbidden element or active attribute.
 */
export function isWellFormed(svg: string): boolean {
  const body = svg.trim();
  if (!body.startsWith('<svg') && !body.startsWith('<?xml')) return false;
  if (DTD.test(body)) return false;
  let failed = false;
  const parser = new DOMParser({
    onError: () => {
      failed = true;
    },
  });
  try {
    const doc = parser.parseFromString(body, 'image/svg+xml');
    if (failed) return false;
    const root = doc.documentElement;
    return root !== null && root.nodeName === 'svg' && safeTree(root as unknown as XmlNode);
  } catch {
    return false;
  }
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
