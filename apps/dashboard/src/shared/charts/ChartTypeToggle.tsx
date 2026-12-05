import { BarChart3, LineChart as LineIcon } from 'lucide-react';
import { tr, type Lang } from '../i18n/i18n.js';

interface Props {
  lang: Lang;
  value: 'bar' | 'line';
  onChange: (next: 'bar' | 'line') => void;
}

/** Bars / lines switch shared by every chart (single series, A/B and several series). */
export function ChartTypeToggle({ lang, value, onChange }: Props) {
  return (
    <>
      {(['bar', 'line'] as const).map((type) => (
        <button
          key={type}
          type="button"
          onClick={() => onChange(type)}
          aria-pressed={value === type}
          className="ui-control ui-press inline-flex min-h-11 items-center gap-1 rounded border px-2 py-1 text-xs sm:min-h-8"
          style={{
            borderColor: value === type ? 'var(--accent)' : 'var(--border)',
            color: value === type ? 'var(--accent)' : 'var(--text-muted)',
          }}
        >
          {type === 'bar' ? (
            <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <LineIcon className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          {tr(lang, `chart.${type}`)}
        </button>
      ))}
    </>
  );
}
