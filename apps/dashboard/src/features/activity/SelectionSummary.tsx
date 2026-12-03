import type { RangeSelection } from '../../shared/data/range-selection.js';
import { tr, type Lang } from '../../shared/i18n/i18n.js';

interface SelectionSummaryProps {
  lang: Lang;
  selection: RangeSelection;
}

const span = (i: { start: string; end: string } | null): string =>
  i ? `${i.start} → ${i.end}` : '—';

/** States what was requested, what is represented and how well it is covered (never implicit). */
export function SelectionSummary({ lang, selection }: SelectionSummaryProps) {
  return (
    <div
      className="space-y-1 rounded-lg border px-4 py-2 text-xs"
      style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      role="status"
    >
      <p>
        <strong>{tr(lang, 'sel.requested')}:</strong> {span(selection.requested)}
      </p>
      <p>
        <strong>{tr(lang, 'sel.represented')}:</strong> {span(selection.represented)}
      </p>
      <p>
        <strong>{tr(lang, 'sel.coverage')}:</strong>{' '}
        {tr(lang, `sel.coverage.${selection.coverage}`)}
      </p>
      {selection.issues.map((issue) => (
        <p key={issue} style={{ color: 'var(--text-muted)' }}>
          {tr(lang, `sel.issue.${issue}`)}
        </p>
      ))}
    </div>
  );
}
