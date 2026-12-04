import { CalendarDays, ChevronDown } from 'lucide-react';
import { createPortal } from 'react-dom';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { PublicDataset } from '@byetevinn/contracts';
import { tr, type Lang } from '../../i18n/i18n.js';
import {
  formatSelectionSummary,
  getCoverageBounds,
  type DateSelection,
} from '../../data/date-range-presets.js';

const LazyPopover = lazy(() => import('./DateRangePopover.js'));

interface DateRangePickerProps {
  lang: Lang;
  dataset: PublicDataset;
  value: DateSelection;
  defaultSelection: DateSelection;
  onChange: (next: DateSelection) => void;
  label?: string;
}

export function DateRangePicker({
  lang,
  dataset,
  value,
  defaultSelection,
  onChange,
  label,
}: DateRangePickerProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const bounds = getCoverageBounds(dataset);
  const summary = formatSelectionSummary(lang, value, tr);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Element;
      if (rootRef.current?.contains(target) || target.closest?.('[data-calendar-popover]')) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative inline-block">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={label ? `${label}: ${summary}` : summary}
        className="ui-control inline-flex h-9 min-w-[210px] items-center justify-between gap-2 rounded-md border px-2.5 text-xs font-medium"
        style={{
          backgroundColor: 'var(--bg)',
          borderColor: 'var(--border)',
          color: 'var(--text)',
        }}
      >
        <span className="inline-flex min-w-0 items-center gap-1.5">
          <CalendarDays className="h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden="true" />
          <span className="truncate tabular-nums">{summary}</span>
        </span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-75" aria-hidden="true" />
      </button>

      {open &&
        createPortal(
          <Suspense
            fallback={
              <div
                className="fixed left-3 top-20 z-50 rounded-lg border px-4 py-3 text-xs shadow-lg"
                style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
              >
                {tr(lang, 'state.loading')}
              </div>
            }
          >
            <LazyPopover
              lang={lang}
              bounds={bounds}
              anchorRef={triggerRef}
              initial={value}
              defaultSelection={defaultSelection}
              onCancel={() => {
                setOpen(false);
                triggerRef.current?.focus();
              }}
              onApply={(next) => {
                onChange(next);
                setOpen(false);
                triggerRef.current?.focus();
              }}
            />
          </Suspense>,
          document.body,
        )}
    </div>
  );
}
