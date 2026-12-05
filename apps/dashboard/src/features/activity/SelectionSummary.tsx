import type { RangeSelection } from '../../shared/data/range-selection.js';
import { tr, type Lang } from '../../shared/i18n/i18n.js';
import { DetailList } from '../../shared/ui/DetailList.js';
import { InfoTip } from '../../shared/ui/InfoTip.js';
import { PeriodInProgress } from '../../shared/ui/PeriodInProgress.js';

interface SelectionSummaryProps {
  lang: Lang;
  selection: RangeSelection;
}

type Span = { start: string; end: string } | null;
const span = (i: Span): string => (i ? `${i.start} → ${i.end}` : '—');
const same = (a: Span, b: Span): boolean => a?.start === b?.start && a?.end === b?.end;

/**
 * The date picker is the primary source of the period. This row adds, only when needed, a single
 * "in progress" indication and a short warning (divergence, partial coverage, issues); requested,
 * represented, reference, granularity and coverage live in the details popover.
 */
export function SelectionSummary({ lang, selection }: SelectionSummaryProps) {
  const differs = !same(selection.requested, selection.represented);
  const open = selection.points.some((p) => p.state === 'partial');
  const warnings = [
    differs ? tr(lang, 'pd.warn.differs') : null,
    selection.coverage === 'partial' ? tr(lang, 'pd.warn.partial') : null,
    selection.coverage === 'none' ? tr(lang, 'sel.coverage.none') : null,
    ...selection.issues.map((i) => tr(lang, `sel.issue.${i}`)),
  ].filter((w): w is string => w !== null);
  const rows = [
    { label: tr(lang, 'sel.requested'), value: span(selection.requested) },
    { label: tr(lang, 'sel.represented'), value: span(selection.represented) },
    { label: tr(lang, 'sel.coverage'), value: tr(lang, `sel.coverage.${selection.coverage}`) },
    { label: tr(lang, 'pd.reference'), value: selection.referenceDate },
    { label: tr(lang, 'pd.granularity'), value: tr(lang, `filter.${selection.granularity}`) },
    ...(open ? [{ label: tr(lang, 'pd.state'), value: tr(lang, 'pd.state.open') }] : []),
  ];
  const title = tr(lang, 'pd.details');
  return (
    <div className="space-y-1 text-xs" data-testid="selection-summary">
      <div className="flex flex-wrap items-center gap-2">
        {open && <PeriodInProgress lang={lang} />}
        <InfoTip
          lang={lang}
          id="selection-details"
          title={tr(lang, 'pd.details.title')}
          short={span(selection.represented)}
          label={title}
          triggerLabel={`${title}: ${span(selection.requested)}`}
          body={<DetailList rows={rows} />}
        />
      </div>
      {warnings.length > 0 && (
        <p role="status" style={{ color: 'var(--text-muted)' }}>
          {warnings.join(' · ')}
        </p>
      )}
    </div>
  );
}
