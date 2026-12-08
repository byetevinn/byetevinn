import { Menu, RefreshCw, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useApp, type AreaId } from '../providers/AppContext.js';
import { tr } from '../../shared/i18n/i18n.js';
import { getAppBuildSha, getAppVersion } from '../../shared/lib/app-version.js';
import { LanguageMenu } from '../../shared/ui/LanguageMenu.js';
import { ThemeSegmented } from '../../shared/ui/ThemeSegmented.js';
import { useHeaderScrollPadding } from './useHeaderScrollPadding.js';
import { profileLinks } from './profile-links.js';

interface AppShellProps {
  children: ReactNode;
  onRefresh: () => void;
  refreshing?: boolean;
  refreshNote?: string | null;
  /** Compact global synchronization status, shown right next to refresh. */
  status?: ReactNode;
}

const AREAS: readonly AreaId[] = [
  'overview',
  'activity',
  'history',
  'code',
  'languages',
  'methodology',
];

export function AppShell({
  children,
  onRefresh,
  refreshing = false,
  refreshNote = null,
  status = null,
}: AppShellProps) {
  const { filters, updateFilters, theme, setTheme } = useApp();
  const { lang, area } = filters;
  const links = profileLinks(lang);
  const [mobileOpen, setMobileOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  useHeaderScrollPadding(menuRef);

  useEffect(() => {
    if (!mobileOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMobileOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [mobileOpen]);

  const selectArea = (next: AreaId): void => {
    updateFilters({ area: next });
    setMobileOpen(false);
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

      <header ref={menuRef} className="ui-header-surface sticky top-0 z-30 pt-2.5 pb-2">
        <div className="ui-container flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-baseline gap-2.5">
            <h1 className="shrink-0 text-sm font-bold tracking-tight sm:text-base">byetevinn</h1>
            <span className="hidden text-xs sm:inline" style={{ color: 'var(--text-muted)' }}>
              Engineering Analytics
            </span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            {status}
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              aria-busy={refreshing}
              className="ui-control inline-flex h-11 w-11 items-center justify-center gap-1.5 rounded-md border text-xs font-medium sm:h-9 sm:w-auto sm:min-w-[116px] sm:px-2.5"
              style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
              aria-label={refreshing ? tr(lang, 'action.refreshing') : tr(lang, 'action.refresh')}
              title={refreshing ? tr(lang, 'action.refreshing') : tr(lang, 'action.refresh')}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 shrink-0 ${refreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span className="hidden sm:inline">
                {refreshing ? tr(lang, 'action.refreshing') : tr(lang, 'action.refresh')}
              </span>
            </button>

            <LanguageMenu lang={lang} onChange={(next) => updateFilters({ lang: next })} />

            <div className="hidden md:block">
              <ThemeSegmented lang={lang} theme={theme} onChange={setTheme} compact />
            </div>

            <button
              ref={triggerRef}
              type="button"
              onClick={() => setMobileOpen((o) => !o)}
              aria-expanded={mobileOpen}
              aria-controls="mobile-nav-panel"
              aria-label={mobileOpen ? tr(lang, 'nav.closeMenu') : tr(lang, 'nav.menu')}
              className="ui-control inline-flex h-11 items-center gap-1 rounded-md border px-2 text-xs font-medium whitespace-nowrap md:hidden"
              style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
            >
              <span className="max-w-[66px] truncate sm:max-w-none">{tr(lang, `nav.${area}`)}</span>
              {mobileOpen ? (
                <X className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <Menu className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        <nav
          aria-label={tr(lang, 'nav.primary')}
          className="ui-container mt-2 hidden items-center gap-1 border-t pt-1.5 md:flex"
          style={{ borderColor: 'var(--border)' }}
        >
          {AREAS.map((a) => {
            const active = area === a;
            return (
              <button
                key={a}
                type="button"
                onClick={() => selectArea(a)}
                aria-current={active ? 'page' : undefined}
                className="ui-control relative shrink-0 rounded-md px-3 py-1.5 text-xs font-medium"
                style={{
                  color: active ? 'var(--text)' : 'var(--text-muted)',
                  backgroundColor: active ? 'var(--bg)' : 'transparent',
                }}
              >
                {tr(lang, `nav.${a}`)}
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute right-2 bottom-0 left-2 h-0.5 rounded-full"
                    style={{ backgroundColor: 'var(--accent)' }}
                  />
                )}
              </button>
            );
          })}
        </nav>

        {mobileOpen && (
          <div
            id="mobile-nav-panel"
            className="ui-dropdown ui-container mt-2 space-y-2 border-t pt-2.5 md:hidden"
            style={{ borderColor: 'var(--border)' }}
          >
            <nav aria-label={tr(lang, 'nav.primary')} className="grid grid-cols-2 gap-1.5">
              {AREAS.map((a) => {
                const active = area === a;
                return (
                  <button
                    key={a}
                    type="button"
                    onClick={() => selectArea(a)}
                    aria-current={active ? 'page' : undefined}
                    className="ui-control flex items-center justify-between rounded-md border px-3 py-2 text-left text-xs font-medium"
                    style={{
                      backgroundColor: active ? 'var(--bg)' : 'transparent',
                      borderColor: active ? 'var(--accent)' : 'var(--border)',
                      color: active ? 'var(--text)' : 'var(--text-muted)',
                    }}
                  >
                    <span>{tr(lang, `nav.${a}`)}</span>
                  </button>
                );
              })}
            </nav>
            <div className="flex items-center justify-between pt-1">
              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                {tr(lang, 'theme.label')}
              </span>
              <ThemeSegmented lang={lang} theme={theme} onChange={setTheme} />
            </div>
          </div>
        )}

        <span className="sr-only" aria-live="polite">
          {refreshNote ?? ''}
        </span>
      </header>

      <main id="main-content" tabIndex={-1} className="ui-container flex-1 py-6">
        <div key={area} className="ui-enter">
          {children}
        </div>
      </main>

      <footer
        className="border-t py-4 text-center text-xs"
        style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
      >
        <div className="ui-container">
          <p>{tr(lang, 'footer.note')}</p>
          <p className="mt-1 flex flex-wrap items-center justify-center gap-x-4">
            {(
              [
                [links.profile, 'footer.profile'],
                [links.analytics, 'footer.analytics'],
              ] as const
            ).map(([href, key]) => (
              <a
                key={key}
                href={href}
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center underline sm:min-h-8"
                hrefLang={lang === 'pt-BR' ? 'pt-BR' : 'en'}
              >
                {tr(lang, key)}
              </a>
            ))}
          </p>
          <p className="mt-1 tabular-nums" data-testid="app-version">
            {tr(lang, 'footer.appVersion')} v{getAppVersion()}
            {getAppBuildSha() ? ` · ${getAppBuildSha()}` : ''}
          </p>
        </div>
      </footer>
    </div>
  );
}
