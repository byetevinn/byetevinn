import { tr, type Lang } from '../../shared/i18n/i18n.js';

/** Explicit empty state: nothing is selected on the user's behalf and no chart is faked. */
export function EmptyMetrics({ lang }: { lang: Lang }) {
  const focusPicker = (): void => document.getElementById('activity-metric-trigger')?.focus();
  return (
    <section
      className="rounded-lg border px-4 py-8 text-center text-sm"
      style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      aria-label={tr(lang, 'multi.emptyTitle')}
      data-testid="empty-metrics"
    >
      <p className="font-semibold">{tr(lang, 'multi.emptyTitle')}</p>
      <p className="mt-1" style={{ color: 'var(--text-muted)' }}>
        {tr(lang, 'multi.emptyBody')}
      </p>
      <button
        type="button"
        onClick={focusPicker}
        className="ui-control ui-press mt-3 min-h-11 rounded border px-3 py-1.5 sm:min-h-9"
        style={{ borderColor: 'var(--accent)', color: 'var(--text)' }}
      >
        {tr(lang, 'multi.emptyCta')}
      </button>
    </section>
  );
}
