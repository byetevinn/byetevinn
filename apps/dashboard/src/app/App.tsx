import { useCallback, useEffect, useRef, useState } from 'react';
import { AppProvider, useApp } from './providers/AppContext.js';
import { AppShell } from './layout/AppShell.js';
import { loadPublicDataset, type DatasetState } from '../shared/data/dataset-client.js';
import { StateBanner } from '../shared/ui/StateBanner.js';
import { OverviewPage } from '../features/overview/OverviewPage.js';
import { ActivityPage } from '../features/activity/ActivityPage.js';
import { HistoryPage } from '../features/history/HistoryPage.js';
import { CodePage } from '../features/code/CodePage.js';
import { LanguagesPage } from '../features/languages/LanguagesPage.js';
import { MethodologyPage } from '../features/methodology/MethodologyPage.js';
import { ExportMenu } from '../features/export/ExportMenu.js';

const IS_PREVIEW = import.meta.env.VITE_PREVIEW_FIXTURE === 'true';

const previewLoader = IS_PREVIEW
  ? async () => {
      const { syntheticFixtures } = await import('@byetevinn/contracts/fixtures');
      return syntheticFixtures()['full']!;
    }
  : undefined;

function DashboardContent() {
  const { filters, updateFilters } = useApp();
  const [state, setState] = useState<DatasetState>({
    status: 'loading',
    dataset: null,
    stale: false,
    errorCode: null,
  });

  // Only the newest request may update state; older/aborted responses are discarded.
  const current = useRef<AbortController | null>(null);
  const datasetRef = useRef<DatasetState['dataset']>(null);

  const load = useCallback(async () => {
    current.current?.abort();
    const ctrl = new AbortController();
    current.current = ctrl;
    try {
      const next = await loadPublicDataset(
        { previewMode: IS_PREVIEW, signal: ctrl.signal, ...(previewLoader && { previewLoader }) },
        datasetRef.current,
      );
      if (current.current !== ctrl) return;
      datasetRef.current = next.dataset;
      setState(next);
    } catch {
      /* superseded request */
    }
  }, []);

  useEffect(() => {
    void load();
    return () => current.current?.abort();
  }, [load]);

  return (
    <AppShell
      onRefresh={() => void load()}
      actions={
        state.dataset && filters.area === 'activity' ? (
          <ExportMenu dataset={state.dataset} filters={filters} />
        ) : undefined
      }
    >
      <div className="space-y-4">
        {state.dataset?.synthetic && <StateBanner lang={filters.lang} kind="preview" />}
        {state.stale && <StateBanner lang={filters.lang} kind="stale" detail={state.errorCode} />}
        {state.status === 'loading' && <StateBanner lang={filters.lang} kind="loading" />}
        {state.status === 'blocked' && (
          <StateBanner lang={filters.lang} kind="blocked" detail={state.errorCode} />
        )}
        {state.status === 'empty' && <StateBanner lang={filters.lang} kind="empty" />}
        {state.status === 'error' && (
          <StateBanner lang={filters.lang} kind="error" detail={state.errorCode} />
        )}
        {state.status === 'ready' && state.dataset && (
          <>
            {filters.area === 'overview' && (
              <OverviewPage
                dataset={state.dataset}
                lang={filters.lang}
                onNavigate={(area) => updateFilters({ area })}
              />
            )}
            {filters.area === 'activity' && (
              <ActivityPage dataset={state.dataset} filters={filters} onChange={updateFilters} />
            )}
            {filters.area === 'history' && (
              <HistoryPage dataset={state.dataset} lang={filters.lang} />
            )}
            {filters.area === 'code' && <CodePage dataset={state.dataset} lang={filters.lang} />}
            {filters.area === 'languages' && (
              <LanguagesPage dataset={state.dataset} lang={filters.lang} />
            )}
            {filters.area === 'methodology' && (
              <MethodologyPage dataset={state.dataset} lang={filters.lang} />
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}

export function App() {
  return (
    <AppProvider>
      <DashboardContent />
    </AppProvider>
  );
}
