import { Info, X } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { tr, type Lang } from '../i18n/i18n.js';
import { placeHelp } from './help-placement.js';

export interface InfoTipProps {
  lang: Lang;
  /** Stable id, exposed as `data-help-popover` for tests. */
  id: string;
  title: string;
  /** One line: shown as tooltip on hover/focus and as the first line of the popover. */
  short: string;
  /** Popover body (static help text or dynamic details such as period and sync timestamps). */
  body: ReactNode;
  /** Accessible name of the trigger; defaults to `Open help: <title>`. */
  triggerLabel?: string;
  /** Optional visible text next to the icon (contextual action such as "Period details"). */
  label?: string;
}

type Mode = 'closed' | 'tip' | 'pop';

/**
 * Shared accessible disclosure: a discrete info icon (optionally with a visible label). Hover/focus shows the short text (tooltip); click/tap/Enter
 * opens the full explanation (popover) that closes with Escape, outside click or Close and gives
 * focus back to the icon. Never depends on hover alone, on colour or on the `title` attribute.
 */
export function InfoTip({
  lang,
  id,
  title,
  short,
  body,
  triggerLabel,
  label: visible,
}: InfoTipProps) {
  const [mode, setMode] = useState<Mode>('closed');
  const [style, setStyle] = useState<CSSProperties>({ visibility: 'hidden' });
  const btnRef = useRef<HTMLButtonElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const uid = useId();

  const reposition = useCallback((): void => {
    const a = btnRef.current?.getBoundingClientRect();
    const b = boxRef.current;
    if (!a || !b) return;
    const p = placeHelp(
      { left: a.left, top: a.top, right: a.right, bottom: a.bottom },
      { width: mode === 'pop' ? 320 : 260, height: b.offsetHeight },
      { width: document.documentElement.clientWidth, height: window.innerHeight },
    );
    setStyle({
      position: 'fixed',
      left: p.left,
      top: p.top,
      maxWidth: p.maxWidth,
      width: mode === 'pop' ? 320 : 260,
    });
  }, [mode]);

  useLayoutEffect(() => {
    if (mode !== 'closed') reposition();
  }, [mode, reposition]);

  useEffect(() => {
    if (mode === 'closed') return;
    const onScroll = (): void => reposition();
    window.addEventListener('resize', onScroll);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('resize', onScroll);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [mode, reposition]);

  useEffect(() => {
    if (mode !== 'pop') return;
    boxRef.current?.focus({ preventScroll: true });
    const out = (e: MouseEvent): void => {
      const t = e.target as Node;
      if (!boxRef.current?.contains(t) && !btnRef.current?.contains(t)) setMode('closed');
    };
    document.addEventListener('mousedown', out);
    return () => document.removeEventListener('mousedown', out);
  }, [mode]);

  const closePop = (): void => {
    setMode('closed');
    btnRef.current?.focus();
  };
  const label = triggerLabel ?? `${tr(lang, 'help.open')}: ${title}`;

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        aria-label={label}
        aria-expanded={mode === 'pop'}
        aria-describedby={mode === 'tip' ? `${uid}-tip` : undefined}
        onMouseEnter={() => setMode((m) => (m === 'closed' ? 'tip' : m))}
        onMouseLeave={() => setMode((m) => (m === 'tip' ? 'closed' : m))}
        onFocus={() => setMode((m) => (m === 'closed' ? 'tip' : m))}
        onBlur={() => setMode((m) => (m === 'tip' ? 'closed' : m))}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && mode !== 'closed') {
            e.stopPropagation();
            setMode('closed');
          }
        }}
        onClick={(e) => {
          e.preventDefault(); // may live inside a <label>
          e.stopPropagation();
          setMode((m) => (m === 'pop' ? 'closed' : 'pop'));
        }}
        className={
          visible
            ? 'ui-control ui-press inline-flex min-h-11 shrink-0 items-center gap-1 rounded-md px-2 text-xs sm:min-h-8'
            : 'ui-control ui-press -my-3 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full align-middle sm:-my-2 sm:h-8 sm:w-8'
        }
        style={{ color: 'var(--text-muted)' }}
      >
        <Info className="h-3.5 w-3.5" aria-hidden="true" />
        {visible && <span>{visible}</span>}
      </button>
      {mode !== 'closed' &&
        createPortal(
          mode === 'tip' ? (
            <div
              ref={boxRef}
              id={`${uid}-tip`}
              role="tooltip"
              style={{ ...boxStyle, ...style }}
              className="pointer-events-none z-50 rounded border px-2.5 py-1.5 text-xs shadow-md"
            >
              {short}
            </div>
          ) : (
            <div
              ref={boxRef}
              role="dialog"
              aria-label={title}
              tabIndex={-1}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  closePop();
                }
              }}
              style={{ ...boxStyle, ...style }}
              className="z-50 space-y-1.5 rounded-md border p-3 text-xs shadow-lg focus:outline-none"
              data-help-popover={id}
            >
              <div className="flex items-start justify-between gap-2">
                <p className="text-sm font-semibold">{title}</p>
                <button
                  type="button"
                  onClick={closePop}
                  aria-label={tr(lang, 'help.close')}
                  className="ui-control -mr-1 -mt-1 inline-flex h-8 w-8 items-center justify-center rounded"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <p>{short}</p>
              {body}
            </div>
          ),
          document.body,
        )}
    </>
  );
}

const boxStyle: CSSProperties = {
  backgroundColor: 'var(--surface)',
  borderColor: 'var(--border)',
  color: 'var(--text)',
};
