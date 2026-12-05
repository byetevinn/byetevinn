import { Code2, Layers, Terminal } from 'lucide-react';
import { useEffect, useState } from 'react';
import { resolveLanguage } from './language-icons.js';

const SIZE = 18;

/** Each logo is its own lazy module (a local URL): nothing is fetched until a language needs it. */
const LOADERS = import.meta.glob<string>('./logos/*.svg', { query: '?url', import: 'default' });

function useLogoUrl(file: string | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const load = file ? LOADERS[`./logos/${file}`] : undefined;
    if (load) void load().then((u) => live && setUrl(u));
    return () => {
      live = false;
    };
  }, [file]);
  return url;
}

const box = { width: SIZE, height: SIZE } as const;

/**
 * Decorative mark before a language name (the text identifies it, so it is aria-hidden). Authentic coloured
 * logo from the local catalog on a neutral chip (contrast in both themes); generic shell is a coloured
 * terminal, "Other" is layers, and only unrecognised names get the neutral fallback.
 */
export function LanguageIcon({ name }: { name: string }) {
  const visual = resolveLanguage(name);
  const url = useLogoUrl(visual.kind === 'logo' ? visual.entry.file : null);
  if (visual.kind === 'logo') {
    return (
      <span
        className="inline-flex shrink-0 items-center justify-center rounded"
        style={{
          ...box,
          backgroundColor: 'var(--logo-bg)',
          boxShadow: 'inset 0 0 0 1px var(--logo-ring)',
        }}
        aria-hidden="true"
        data-lang-icon={visual.entry.id}
      >
        {url && <img src={url} alt="" width={SIZE - 4} height={SIZE - 4} draggable={false} />}
      </span>
    );
  }
  const props = { ...box, className: 'shrink-0', 'aria-hidden': true as const };
  if (visual.kind === 'shell')
    return <Terminal {...props} style={{ color: 'var(--accent)' }} data-lang-icon="shell" />;
  if (visual.kind === 'other')
    return <Layers {...props} style={{ color: 'var(--series-1)' }} data-lang-icon="other" />;
  return <Code2 {...props} style={{ color: 'var(--text-muted)' }} data-lang-icon="fallback" />;
}
