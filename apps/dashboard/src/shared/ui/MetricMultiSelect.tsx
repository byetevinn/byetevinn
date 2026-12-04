import { Check, ChevronDown, Minus } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import type { MetricId } from '@byetevinn/contracts';
import { metricLabel, tr, type Lang } from '../i18n/i18n.js';
import { MetricIcon } from './MetricIcon.js';

interface Props {
  lang: Lang;
  /** Every selectable metric (the whole Explorer catalog; nothing is hidden or capped). */
  options: readonly MetricId[];
  selected: readonly MetricId[];
  /** Next selection in catalog order. An empty list is a valid, explicit state. */
  onChange: (next: MetricId[]) => void;
  /** Id of the empty-state CTA target so it can open this picker. */
  triggerId?: string;
}

/**
 * The single metric control: one trigger summarising the selection, a checkable listbox with the
 * canonical icons/colors and a top "Select all / Clear all" action with an accessible mixed state.
 * Toggling an option never closes the list; Escape or leaving the control does.
 */
export function MetricMultiSelect({ lang, options, selected, onChange, triggerId }: Props) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const uid = useId();
  const all = selected.length === options.length;
  const state: 'true' | 'false' | 'mixed' = all
    ? 'true'
    : selected.length === 0
      ? 'false'
      : 'mixed';

  useEffect(() => {
    if (!open) return;
    listRef.current?.focus({ preventScroll: true });
    const out = (e: Event): void => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', out);
    document.addEventListener('focusin', out);
    return () => {
      document.removeEventListener('mousedown', out);
      document.removeEventListener('focusin', out);
    };
  }, [open]);

  useEffect(() => {
    if (open) document.getElementById(`${uid}-${active}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [open, active, uid]);

  const emit = (set: ReadonlySet<MetricId>): void => onChange(options.filter((o) => set.has(o)));
  const toggle = (id: MetricId): void => {
    const set = new Set(selected);
    if (set.has(id)) set.delete(id);
    else set.add(id);
    emit(set);
  };
  const toggleAll = (): void => (all ? onChange([]) : onChange([...options]));
  const close = (): void => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  const onKey = (e: KeyboardEvent): void => {
    const last = options.length - 1;
    const moves: Record<string, number> = {
      ArrowDown: Math.min(active + 1, last),
      ArrowUp: Math.max(active - 1, 0),
      Home: 0,
      End: last,
    };
    if (e.key in moves) {
      e.preventDefault();
      setActive(moves[e.key]!);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      toggle(options[active]!);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      toggleAll();
    }
  };

  const only = selected.length === 1 ? selected[0]! : null;
  const summary = only
    ? metricLabel(lang, only)
    : selected.length === 0
      ? tr(lang, 'multi.pick')
      : all
        ? `${tr(lang, 'multi.all')} (${selected.length})`
        : tr(lang, 'multi.count').replace('{n}', String(selected.length));

  return (
    <div ref={rootRef} className="relative" data-testid="metric-multiselect">
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className="ui-control flex min-h-11 w-full items-center justify-between gap-2 rounded border px-2 py-1.5 text-left text-sm sm:min-h-9"
        style={{
          borderColor: 'var(--border)',
          backgroundColor: 'var(--bg)',
          color: selected.length === 0 ? 'var(--text-muted)' : 'var(--text)',
        }}
      >
        <span className="inline-flex min-w-0 items-center gap-2">
          {only && <MetricIcon id={only} className="h-4 w-4 shrink-0" />}
          <span className="truncate">{summary}</span>
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 opacity-75" aria-hidden="true" />
      </button>
      {open && (
        <div
          className="ui-dropdown absolute left-0 z-40 mt-1.5 w-full min-w-[17rem] max-w-[calc(100vw-2rem)] rounded-md border shadow-lg"
          style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
          onClick={(e) => e.preventDefault()}
        >
          <button
            type="button"
            role="checkbox"
            aria-checked={state}
            onClick={toggleAll}
            onKeyDown={(e) => e.key === 'Escape' && close()}
            className="flex min-h-11 w-full items-center gap-2 border-b px-3 py-1.5 text-left text-sm font-medium sm:min-h-9"
            style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
          >
            <Box state={state} />
            {all ? tr(lang, 'multi.clearAll') : tr(lang, 'multi.selectAll')}
          </button>
          <ul
            ref={listRef}
            role="listbox"
            aria-multiselectable="true"
            tabIndex={-1}
            aria-label={tr(lang, 'multi.chips')}
            aria-activedescendant={`${uid}-${active}`}
            onKeyDown={onKey}
            className="max-h-64 overflow-y-auto p-1 focus:outline-none"
          >
            {options.map((id, i) => {
              const on = selected.includes(id);
              return (
                <li
                  key={id}
                  id={`${uid}-${i}`}
                  role="option"
                  aria-selected={on}
                  data-value={id}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => toggle(id)}
                  className="flex min-h-11 cursor-pointer items-center gap-2 rounded px-2.5 py-1.5 text-sm sm:min-h-8"
                  style={{
                    color: 'var(--text)',
                    backgroundColor: i === active ? 'var(--bg)' : 'transparent',
                    outline: i === active ? '2px solid var(--accent)' : 'none',
                    outlineOffset: '-2px',
                  }}
                >
                  <Box state={on ? 'true' : 'false'} />
                  <MetricIcon id={id} className="h-4 w-4 shrink-0" />
                  <span>{metricLabel(lang, id)}</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

function Box({ state }: { state: 'true' | 'false' | 'mixed' }) {
  return (
    <span
      aria-hidden="true"
      className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border"
      style={{
        borderColor: state === 'false' ? 'var(--border)' : 'var(--accent)',
        backgroundColor: state === 'false' ? 'transparent' : 'var(--accent)',
        color: 'var(--on-accent)',
      }}
    >
      {state === 'true' && <Check className="h-3 w-3" />}
      {state === 'mixed' && <Minus className="h-3 w-3" />}
    </span>
  );
}
