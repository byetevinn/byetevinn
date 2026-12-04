import { Globe, Monitor, Moon, RefreshCw, Sun } from 'lucide-react';
import type { ReactNode } from 'react';
import { useApp, type AreaId, type ThemePref } from '../providers/AppContext.js';
import { tr } from '../../shared/i18n/i18n.js';

interface AppShellProps {
  children: ReactNode;
  onRefresh: () => void;
  actions?: ReactNode;
}

const AREAS: readonly AreaId[] = [
  'overview',
  'activity',
  'history',
  'code',
  'languages',
  'methodology',
];

export function AppShell({ children, onRefresh, actions }: AppShellProps) {
  const { filters, updateFilters, theme, setTheme } = useApp();
  const { lang, area } = filters;

  const cycleTheme = () => {
    const order: ThemePref[] = ['system', 'dark', 'light'];
    const next = order[(order.indexOf(theme) + 1) % order.length]!;
    setTheme(next);
  };

  return (
    <div
      className="min-h-screen flex flex-col"
      style={{ backgroundColor: 'var(--bg)', color: 'var(--text)' }}
    >
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-50 focus:rounded focus:border focus:px-3 focus:py-1.5 focus:text-xs"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--accent)',
          color: 'var(--text)',
        }}
      >
        {lang === 'pt-BR' ? 'Ir para o conteúdo principal' : 'Skip to main content'}
      </a>
      <header
        className="border-b px-4 py-3 sm:px-6"
        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      >
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h1 className="text-base font-bold tracking-tight">byetevinn</h1>
            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Engineering Analytics
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {actions}
            <button
              type="button"
              onClick={onRefresh}
              className="ui-control ui-press inline-flex items-center gap-1 rounded border px-2 py-1 text-xs"
              style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
              aria-label={tr(lang, 'action.refresh')}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">{tr(lang, 'action.refresh')}</span>
            </button>
            <button
              type="button"
              onClick={() => updateFilters({ lang: lang === 'en' ? 'pt-BR' : 'en' })}
              className="ui-control ui-press inline-flex items-center gap-1 rounded border px-2 py-1 text-xs"
              style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
              aria-label="Language"
            >
              <Globe className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{lang}</span>
            </button>
            <button
              type="button"
              onClick={cycleTheme}
              className="ui-control ui-press inline-flex items-center gap-1 rounded border px-2 py-1 text-xs"
              style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
              aria-label={`Theme: ${theme}`}
            >
              {theme === 'light' ? (
                <Sun className="h-3.5 w-3.5" aria-hidden="true" />
              ) : theme === 'dark' ? (
                <Moon className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Monitor className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">{tr(lang, `theme.${theme}`)}</span>
            </button>
          </div>
        </div>

        <nav
          aria-label="Primary"
          className="mx-auto mt-3 flex max-w-6xl gap-1 overflow-x-auto pb-1"
        >
          {AREAS.map((a) => {
            const active = area === a;
            return (
              <button
                key={a}
                type="button"
                onClick={() => updateFilters({ area: a })}
                aria-current={active ? 'page' : undefined}
                className="ui-control ui-press shrink-0 rounded-md px-2.5 py-1.5 text-xs font-medium sm:px-3"
                style={{
                  backgroundColor: active ? 'var(--bg)' : 'transparent',
                  color: active ? 'var(--text)' : 'var(--text-muted)',
                  border: active ? '1px solid var(--border)' : '1px solid transparent',
                }}
              >
                {tr(lang, `nav.${a}`)}
              </button>
            );
          })}
        </nav>
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="ui-enter mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6"
      >
        {children}
      </main>

      <footer
        className="border-t px-4 py-4 text-center text-xs sm:px-6"
        style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
      >
        <p>{tr(lang, 'footer.note')}</p>
        <p>
          <a
            href="https://github.com/byetevinn/byetevinn#readme"
            rel="noopener noreferrer"
            className="underline"
            hrefLang={lang === 'pt-BR' ? 'pt-BR' : 'en'}
          >
            {tr(lang, 'footer.profile')}
          </a>
        </p>
      </footer>
    </div>
  );
}
