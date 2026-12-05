import { tr, type Lang } from '../i18n/i18n.js';

/** The single, compact "period in progress" indication for the selector that governs a scope. */
export function PeriodInProgress({ lang }: { lang: Lang }) {
  return (
    <span
      data-testid="period-in-progress"
      title={tr(lang, 'pd.inProgress.hint')}
      className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium"
      style={{ borderColor: 'var(--border)', color: 'var(--warning)' }}
    >
      <span aria-hidden="true">◐</span>
      {tr(lang, 'pd.inProgress')}
    </span>
  );
}
