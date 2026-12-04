import { useState } from 'react';
import type { PublicDataset } from '@byetevinn/contracts';
import { Download } from 'lucide-react';
import type { UrlFilterState } from '../../app/providers/AppContext.js';
import { HelpTip } from '../../shared/ui/HelpTip.js';
import { tr } from '../../shared/i18n/i18n.js';
import { buildCsvExport, buildJsonExport, safeExportFilename } from './export-utils.js';

interface ExportMenuProps {
  dataset: PublicDataset;
  filters: UrlFilterState;
}

function triggerDownload(content: string, mime: string, filename: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function isIncompleteComparison(f: UrlFilterState): boolean {
  if (f.compare === 'years') return !f.ya || !f.yb;
  if (f.compare === 'periods') return !f.af || !f.at || !f.bf || !f.bt;
  return false;
}

export function ExportMenu({ dataset, filters }: ExportMenuProps) {
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const incomplete = isIncompleteComparison(filters);
  const disabled = filters.noMetric && filters.area === 'activity';

  const handleCsv = (): void => {
    try {
      triggerDownload(
        buildCsvExport(dataset, filters),
        'text/csv;charset=utf-8',
        safeExportFilename('csv', filters),
      );
      setFeedback({ kind: 'ok', text: tr(filters.lang, 'export.doneCsv') });
    } catch {
      setFeedback({ kind: 'error', text: tr(filters.lang, 'export.failed') });
    }
  };

  const handleJson = (): void => {
    try {
      triggerDownload(
        JSON.stringify(buildJsonExport(dataset, filters), null, 2) + '\n',
        'application/json;charset=utf-8',
        safeExportFilename('json', filters),
      );
      setFeedback({ kind: 'ok', text: tr(filters.lang, 'export.doneJson') });
    } catch {
      setFeedback({ kind: 'error', text: tr(filters.lang, 'export.failed') });
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={handleCsv}
        disabled={disabled}
        className="ui-control inline-flex items-center gap-1 rounded border px-2.5 py-1 text-xs"
        style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
      >
        <Download className="h-3.5 w-3.5" aria-hidden="true" />
        {tr(filters.lang, 'action.exportCsv')}
      </button>
      <button
        type="button"
        onClick={handleJson}
        disabled={disabled}
        className="ui-control inline-flex items-center gap-1 rounded border px-2.5 py-1 text-xs"
        style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
      >
        <Download className="h-3.5 w-3.5" aria-hidden="true" />
        {tr(filters.lang, 'action.exportJson')}
      </button>
      <HelpTip lang={filters.lang} topic="export" />
      {disabled && (
        <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
          {tr(filters.lang, 'multi.emptyBody')}
        </span>
      )}
      {incomplete && (
        <span className="text-xs" style={{ color: 'var(--warning)' }}>
          {tr(filters.lang, 'export.incompleteHint')}
        </span>
      )}
      {feedback && (
        <span
          className="text-xs"
          role={feedback.kind === 'error' ? 'alert' : 'status'}
          aria-live="polite"
          style={{ color: feedback.kind === 'error' ? 'var(--danger)' : 'var(--text-muted)' }}
        >
          {feedback.text}
        </span>
      )}
    </div>
  );
}
