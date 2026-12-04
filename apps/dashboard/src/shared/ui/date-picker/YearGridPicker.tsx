import { useState } from 'react';
import type { CoverageBounds } from '../../data/date-range-presets.js';

interface YearGridPickerProps {
  bounds: CoverageBounds;
  from: string;
  to: string;
  onSelectRange: (from: string, to: string, singleYear?: string) => void;
}

export function YearGridPicker({ bounds, from, to, onSelectRange }: YearGridPickerProps) {
  const [anchorY, setAnchorY] = useState<string | null>(null);
  const currentYear = bounds.refDate.slice(0, 4);
  const years = Array.from(new Set([...bounds.years, currentYear])).sort();
  const selStartY = from ? from.slice(0, 4) : '';
  const selEndY = to ? to.slice(0, 4) : '';

  const handleClick = (y: string) => {
    const endOf = (yr: string) => (yr === currentYear ? bounds.refDate : `${yr}-12-31`);
    if (!anchorY) {
      setAnchorY(y);
      onSelectRange(`${y}-01-01`, endOf(y), y);
      return;
    }
    const [a, b] = anchorY <= y ? [anchorY, y] : [y, anchorY];
    setAnchorY(null);
    onSelectRange(`${a}-01-01`, endOf(b), a === b ? a : undefined);
  };

  return (
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
      {years.map((y) => {
        const isEdge = y === selStartY || y === selEndY;
        const inRange = selStartY !== '' && selEndY !== '' && y >= selStartY && y <= selEndY;
        const isPartial = y === currentYear;
        return (
          <button
            key={y}
            type="button"
            onClick={() => handleClick(y)}
            aria-pressed={inRange}
            className="ui-control rounded-md border px-3 py-2.5 text-xs font-semibold tabular-nums"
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
            {y}
            {isPartial ? ' ◐' : ''}
          </button>
        );
      })}
    </div>
  );
}
