import { PublicDatasetSchema, type PublicDataset } from '@byetevinn/contracts';
import { findSensitiveStrings } from '@byetevinn/privacy';

export class RenderError extends Error {
  constructor(readonly code: 'DATASET_INVALID' | 'SENSITIVE_INPUT' | 'UNSAFE_SVG' | 'NOT_PREVIEW') {
    super(`svg renderer refused [${code}]`);
    this.name = 'RenderError';
  }
}

/**
 * Boundary validation: the renderer never trusts a TypeScript brand. The input is parsed against the
 * public contract and scanned for sensitive strings; synthetic data is only accepted when the caller
 * declares a preview (so fixtures can never be rendered as the maintainer's real metrics).
 */
export function prepare(input: unknown, opts: { preview: boolean }): PublicDataset {
  const parsed = PublicDatasetSchema.safeParse(input);
  if (!parsed.success) throw new RenderError('DATASET_INVALID');
  if (findSensitiveStrings(input).length > 0) throw new RenderError('SENSITIVE_INPUT');
  if (parsed.data.synthetic !== opts.preview) throw new RenderError('NOT_PREVIEW');
  return parsed.data;
}

const TAG = /<(\/?)([A-Za-z][\w:-]*)([^>]*?)(\/?)>/g;

/** Minimal well-formedness check (balanced elements) used by tests and the output guard. */
export function isWellFormed(svg: string): boolean {
  const body = svg.replace(/<!--[\s\S]*?-->/g, '').replace(/<\?xml[^>]*\?>/, '');
  const stack: string[] = [];
  let last = 0;
  for (const m of body.matchAll(TAG)) {
    if (body.slice(last, m.index).includes('<')) return false;
    last = (m.index ?? 0) + m[0].length;
    if (m[4] === '/') continue;
    if (m[1] === '/') {
      if (stack.pop() !== m[2]) return false;
    } else stack.push(m[2]!);
  }
  return stack.length === 0 && !body.slice(last).includes('<');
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
