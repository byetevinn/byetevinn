import { localDate, type PublicDataset } from '@byetevinn/contracts';
import type { DateSelection } from '../../shared/data/date-range-presets.js';
import { selectionToOvp } from '../../shared/data/date-range-presets.js';
import { tr, type Lang } from '../../shared/i18n/i18n.js';
import { DateRangePicker } from '../../shared/ui/date-picker/DateRangePicker.js';
import { DetailList } from '../../shared/ui/DetailList.js';
import { InfoTip } from '../../shared/ui/InfoTip.js';
import { PeriodInProgress } from '../../shared/ui/PeriodInProgress.js';
import { periodAxes, type OverviewPeriod } from './overview-period.js';

interface PeriodScopeProps {
  lang: Lang;
  dataset: PublicDataset;
  selected: OverviewPeriod;
  pickerVal: DateSelection;
  defaultSel: DateSelection;
  onPeriodChange: ((period: string) => void) | undefined;
  /** Reason shared by every card that cannot be compared (said once). */
  commonNote: string | null;
}

/**
 * The single place that governs the KPI scope: the picker (dates), one "in progress" indication,
 * a short visible warning only when something material differs, and the details in a popover.
 */
export function PeriodScope({
  lang,
  dataset,
  selected,
  pickerVal,
  defaultSel,
  onPeriodChange,
  commonNote,
}: PeriodScopeProps) {
  const { open, gap } = periodAxes(dataset, selected);
  const window = selected.interval;
  const range = window ? `${window.start} → ${window.end}` : tr(lang, 'ov.noPeriod');
  // An open period ends at the reference date: its calendar end is not a divergence.
  const ref = localDate(dataset.generatedAt);
  const shownEnd = window && window.end > ref ? ref : window?.end;
  const differs =
    !!window &&
    !!pickerVal.from &&
    !!pickerVal.to &&
    (pickerVal.from !== window.start || pickerVal.to !== shownEnd);
  const sourcesIncomplete = dataset.coverage.some((c) => c.status !== 'complete');
  const warnings = [
    differs ? tr(lang, 'pd.warn.differs') : null,
    gap ? tr(lang, 'pd.warn.gap') : null,
    sourcesIncomplete ? tr(lang, 'pd.warn.sources') : null,
    !window ? tr(lang, 'ov.noPeriod') : null,
  ].filter((w): w is string => w !== null);
  const state = tr(lang, open ? 'pd.state.open' : gap ? 'pd.state.gap' : 'pd.state.closed');
  const rows = [
    { label: tr(lang, 'pd.state'), value: state },
    { label: tr(lang, 'ov.period'), value: range },
    { label: tr(lang, 'pd.reference'), value: localDate(dataset.generatedAt) },
    {
      label: tr(lang, 'ov.coverage'),
      value: dataset.coverage
        .map((c) => `${tr(lang, `cov.source.${c.source}`)}: ${tr(lang, `cov.status.${c.status}`)}`)
        .join(' · '),
    },
  ];
  return (
    <div className="space-y-1.5 text-xs" data-testid="period-scope">
      <div className="flex flex-wrap items-center gap-2">
        {onPeriodChange && (
          <>
            <span style={{ color: 'var(--text-muted)' }}>{tr(lang, 'ov.choose')}</span>
            <DateRangePicker
              lang={lang}
              dataset={dataset}
              value={pickerVal}
              defaultSelection={defaultSel}
              label={tr(lang, 'ov.choose')}
              onChange={(next) => onPeriodChange(selectionToOvp(next))}
            />
          </>
        )}
        {open && <PeriodInProgress lang={lang} />}
        <InfoTip
          lang={lang}
          id="period-details"
          title={tr(lang, 'pd.details.title')}
          short={range}
          label={tr(lang, 'pd.details')}
          triggerLabel={`${tr(lang, 'pd.details')}: ${range}`}
          body={<DetailList rows={rows} />}
        />
      </div>
      {(warnings.length > 0 || commonNote) && (
        <p role="status" style={{ color: 'var(--text-muted)' }}>
          {[...warnings, commonNote ? `${tr(lang, 'pd.noCompare')}: ${commonNote}` : null]
            .filter(Boolean)
            .join(' · ')}
        </p>
      )}
    </div>
  );
}
