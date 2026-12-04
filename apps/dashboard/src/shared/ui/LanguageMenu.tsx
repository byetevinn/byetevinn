import { Check, ChevronDown } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { tr, type Lang } from '../i18n/i18n.js';
import { BrFlag, UsFlag } from './FlagIcons.js';

interface LanguageMenuProps {
  lang: Lang;
  onChange: (lang: Lang) => void;
}

const OPTIONS: ReadonlyArray<{ value: Lang; short: string; name: string }> = [
  { value: 'pt-BR', short: 'PT-BR', name: 'Português (Brasil)' },
  { value: 'en', short: 'EN', name: 'English' },
];

export function LanguageMenu({ lang, onChange }: LanguageMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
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

  const current = OPTIONS.find((o) => o.value === lang) ?? OPTIONS[1]!;

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${tr(lang, 'lang.label')}: ${current.name}`}
        className="ui-control inline-flex h-11 w-[82px] items-center justify-between gap-1 rounded-md border px-1.5 text-xs font-medium sm:h-9 sm:w-[112px] sm:gap-1.5 sm:px-2.5"
        style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
      >
        <span className="inline-flex items-center gap-1.5 min-w-0">
          {lang === 'pt-BR' ? <BrFlag /> : <UsFlag />}
          <span className="tabular-nums">{current.short}</span>
        </span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-75" aria-hidden="true" />
      </button>

      {open && (
        <ul
          role="listbox"
          aria-label={tr(lang, 'lang.label')}
          className="ui-dropdown absolute right-0 z-40 mt-1.5 w-48 rounded-md border p-1 shadow-lg"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border)',
          }}
        >
          {OPTIONS.map((opt) => {
            const selected = opt.value === lang;
            return (
              <li key={opt.value} role="option" aria-selected={selected}>
                <button
                  type="button"
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                    triggerRef.current?.focus();
                  }}
                  className="ui-control flex w-full items-center justify-between gap-2 rounded px-2.5 py-1.5 text-left text-xs"
                  style={{
                    color: 'var(--text)',
                    backgroundColor: selected ? 'var(--bg)' : 'transparent',
                  }}
                >
                  <span className="flex items-center gap-2">
                    {opt.value === 'pt-BR' ? <BrFlag /> : <UsFlag />}
                    <span>{opt.name}</span>
                  </span>
                  {selected && (
                    <Check
                      className="h-3.5 w-3.5 shrink-0"
                      style={{ color: 'var(--accent)' }}
                      aria-hidden="true"
                    />
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
