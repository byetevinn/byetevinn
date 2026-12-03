import type { PublicDataset } from '@byetevinn/contracts';
import { Download } from 'lucide-react';
import type { UrlFilterState } from '../../app/providers/AppContext.js';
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

export function ExportMenu({ dataset, filters }: ExportMenuProps) {
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={() =>
          triggerDownload(
            buildCsvExport(dataset, filters),
            'text/csv;charset=utf-8',
            safeExportFilename('csv', filters),
          )
        }
        className="inline-flex items-center gap-1 rounded border px-2.5 py-1 text-xs"
        style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
      >
        <Download className="h-3.5 w-3.5" aria-hidden="true" />
        {tr(filters.lang, 'action.exportCsv')}
      </button>
      <button
        type="button"
        onClick={() =>
          triggerDownload(
            JSON.stringify(buildJsonExport(dataset, filters), null, 2) + '\n',
            'application/json;charset=utf-8',
            safeExportFilename('json', filters),
          )
        }
        className="inline-flex items-center gap-1 rounded border px-2.5 py-1 text-xs"
        style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
      >
        <Download className="h-3.5 w-3.5" aria-hidden="true" />
        {tr(filters.lang, 'action.exportJson')}
      </button>
    </div>
  );
}
