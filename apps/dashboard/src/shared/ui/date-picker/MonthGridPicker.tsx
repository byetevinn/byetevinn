import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import type { Lang } from '../../i18n/i18n.js';
import { lastDayOfMonth, TZ, type CoverageBounds } from '../../data/date-range-presets.js';

interface MonthGridPickerProps {
  lang: Lang;
  bounds: CoverageBounds;
  from: string;
  to: string;
  onSelectRange: (from: string, to: string, singleMonth?: string) => void;
}

export function MonthGridPicker({ lang, bounds, from, to, onSelectRange }: MonthGridPickerProps) {
  const minYear = Number(bounds.minDate.slice(0, 4));
  const maxYear = Number(bounds.refDate.slice(0, 4));
  const initialYear = Number((to || bounds.refDate).slice(0, 4));
  const [viewYear, setViewYear] = useState(
    Math.min(maxYear, Math.max(minYear, Number.isFinite(initialYear) ? initialYear : maxYear)),
  );
  const [anchorYm, setAnchorYm] = useState<string | null>(null);

  const fmt = new Intl.DateTimeFormat(lang === 'pt-BR' ? 'pt-BR' : 'en-US', {
    month: 'short',
    timeZone: TZ,
  });

  const selStartYm = from ? from.slice(0, 7) : '';
  const selEndYm = to ? to.slice(0, 7) : '';

  const handleClick = (ym: string) => {
    if (!anchorYm) {
      setAnchorYm(ym);
      const end = lastDayOfMonth(ym);
      onSelectRange(`${ym}-01`, end > bounds.refDate ? bounds.refDate : end, ym);
      return;
    }
    const [a, b] = anchorYm <= ym ? [anchorYm, ym] : [ym, anchorYm];
    setAnchorYm(null);
    const end = lastDayOfMonth(b);
    onSelectRange(`${a}-01`, end > bounds.refDate ? bounds.refDate : end, a === b ? a : undefined);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => setViewYear((y) => Math.max(minYear, y - 1))}
          disabled={viewYear <= minYear}
          className="ui-control inline-flex h-8 w-8 items-center justify-center rounded border"
          style={{ borderColor: 'var(--border)' }}
          aria-label={String(viewYear - 1)}
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        </button>
        <span className="text-sm font-semibold tabular-nums">{viewYear}</span>
        <button
          type="button"
          onClick={() => setViewYear((y) => Math.min(maxYear, y + 1))}
          disabled={viewYear >= maxYear}
          className="ui-control inline-flex h-8 w-8 items-center justify-center rounded border"
          style={{ borderColor: 'var(--border)' }}
          aria-label={String(viewYear + 1)}
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
        {Array.from({ length: 12 }, (_, idx) => {
          const ym = `${viewYear}-${String(idx + 1).padStart(2, '0')}`;
          const disabled = ym < bounds.minDate.slice(0, 7) || ym > bounds.refDate.slice(0, 7);
          const isEdge = ym === selStartYm || ym === selEndYm;
          const inRange =
            selStartYm !== '' && selEndYm !== '' && ym >= selStartYm && ym <= selEndYm;
          const label = fmt.format(new Date(Date.UTC(viewYear, idx, 15, 12, 0, 0)));
          const isPartial = ym === bounds.refDate.slice(0, 7);
          return (
            <button
              key={ym}
              type="button"
              disabled={disabled}
              onClick={() => handleClick(ym)}
              aria-pressed={inRange}
              className="ui-control rounded-md border px-2 py-2 text-xs font-medium capitalize"
              style={{
                borderColor: isEdge ? 'var(--accent)' : 'var(--border)',
                backgroundColor: isEdge
                  ? 'var(--accent)'
                  : inRange
                    ? 'var(--surface-hover)'
                    : 'var(--bg)',
                color: isEdge ? 'var(--on-accent)' : 'var(--text)',
              }}
            >
              {label}
              {isPartial ? ' ◐' : ''}
            </button>
          );
        })}
      </div>
    </div>
  );
}
