import { Check, ChevronDown } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

export interface ListboxOption<T extends string> {
  value: T;
  label: string;
  /** Decorative icon (aria-hidden); the text label is always rendered. */
  icon?: ReactNode;
}

interface ListboxSelectProps<T extends string> {
  value: T;
  options: readonly ListboxOption<T>[];
  onChange: (value: T) => void;
  /** Accessible name of the popup list (the visible field label wraps the trigger). */
  listLabel: string;
  className?: string;
}

/** Accessible listbox picker with icons on every option and the trigger; shared by all filter selects. */
export function ListboxSelect<T extends string>({
  value,
  options,
  onChange,
  listLabel,
  className = '',
}: ListboxSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const uid = useId();
  const current = options.find((o) => o.value === value);
  const optionId = (i: number): string => `${uid}-opt-${i}`;

  useEffect(() => {
    if (!open) return;
    listRef.current?.focus({ preventScroll: true });
    const onDocClick = (e: MouseEvent): void => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open]);

  useEffect(() => {
    if (open)
      document.getElementById(`${uid}-opt-${active}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [open, active, uid]);

  const close = (): void => {
    setOpen(false);
    triggerRef.current?.focus();
  };
  const choose = (i: number): void => {
    const next = options[i];
    if (next) onChange(next.value);
    close();
  };
  const openList = (): void => {
    setActive(
      Math.max(
        0,
        options.findIndex((o) => o.value === value),
      ),
    );
    setOpen(true);
  };

  const onListKey = (e: KeyboardEvent): void => {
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
      choose(active);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'Tab') {
      setOpen(false);
    } else if (e.key.length === 1) {
      const q = e.key.toLowerCase();
      const hit = options.findIndex((o, i) => i > active && o.label.toLowerCase().startsWith(q));
      const wrap = options.findIndex((o) => o.label.toLowerCase().startsWith(q));
      if (hit >= 0 || wrap >= 0) setActive(hit >= 0 ? hit : wrap);
    }
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => (open ? close() : openList())}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            openList();
          }
        }}
        className={`ui-control flex min-h-11 w-full items-center justify-between gap-2 rounded border px-2 py-1.5 text-left text-sm sm:min-h-9 ${className}`}
        style={{
          borderColor: 'var(--border)',
          backgroundColor: 'var(--bg)',
          color: 'var(--text)',
        }}
      >
        <span className="inline-flex min-w-0 items-center gap-2">
          {current?.icon}
          <span className="truncate">{current?.label}</span>
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 opacity-75" aria-hidden="true" />
      </button>
      {open && (
        <ul
          ref={listRef}
          role="listbox"
          tabIndex={-1}
          aria-label={listLabel}
          aria-activedescendant={optionId(active)}
          onKeyDown={onListKey}
          // The picker lives inside a <label>: stop label activation from re-opening the trigger.
          onClick={(e) => e.preventDefault()}
          className="ui-dropdown absolute left-0 right-0 z-40 mt-1.5 max-h-72 overflow-y-auto rounded-md border p-1 shadow-lg focus:outline-none"
          style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
        >
          {options.map((o, i) => {
            const selected = o.value === value;
            return (
              <li
                key={o.value}
                id={optionId(i)}
                role="option"
                aria-selected={selected}
                data-value={o.value}
                onMouseEnter={() => setActive(i)}
                onClick={() => choose(i)}
                className="flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded px-2.5 py-1.5 text-left text-sm sm:min-h-8"
                style={{
                  color: 'var(--text)',
                  backgroundColor: i === active ? 'var(--bg)' : 'transparent',
                  outline: i === active ? '2px solid var(--accent)' : 'none',
                  outlineOffset: '-2px',
                }}
              >
                <span className="inline-flex min-w-0 items-center gap-2">
                  {o.icon}
                  <span>{o.label}</span>
                </span>
                {selected && (
                  <Check
                    className="h-4 w-4 shrink-0"
                    style={{ color: 'var(--accent)' }}
                    aria-hidden="true"
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
