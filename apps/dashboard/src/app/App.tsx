import { useCallback, useEffect, useRef, useState } from 'react';
import { AppProvider, useApp } from './providers/AppContext.js';
import { AppShell } from './layout/AppShell.js';
import {
  defaultSnapshotUrls,
  loadPublicDataset,
  type DatasetState,
} from '../shared/data/dataset-client.js';
import { nextPollDelay, POLL_BASE_MS } from '../shared/data/polling.js';
import { SyncStatus } from '../shared/ui/SyncStatus.js';
import { StateBanner } from '../shared/ui/StateBanner.js';
import { DashboardSkeleton } from '../shared/ui/Skeleton.js';
import { tr } from '../shared/i18n/i18n.js';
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
      const scenario =
        typeof window !== 'undefined'
          ? new URLSearchParams(window.location.search).get('scenario')
          : null;
      if (scenario === 'large')
        return (await import('../dev/large-fixture.js')).largeSyntheticDataset();
      const mod = await import('@byetevinn/contracts/fixtures');
      if (scenario && scenario !== 'visual') {
        return mod.syntheticFixtures()[scenario] ?? mod.visualPreviewDataset();
      }
      return mod.visualPreviewDataset();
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

  const [refreshing, setRefreshing] = useState(false);
  const [refreshNote, setRefreshNote] = useState<string | null>(null);

  // Only the newest request may update state; older/aborted responses are discarded.
  const current = useRef<AbortController | null>(null);
  const datasetRef = useRef<DatasetState['dataset']>(null);
  const langRef = useRef(filters.lang);
  langRef.current = filters.lang;

  const load = useCallback(async (manual = false): Promise<DatasetState | null> => {
    current.current?.abort();
    const ctrl = new AbortController();
    current.current = ctrl;
    if (manual) {
      setRefreshing(true);
      setRefreshNote(null);
    }
    try {
      const prevGen = datasetRef.current?.generatedAt;
      const next = await loadPublicDataset(
        {
          previewMode: IS_PREVIEW,
          signal: ctrl.signal,
          ...(previewLoader && { previewLoader }),
          ...(!IS_PREVIEW && defaultSnapshotUrls()),
        },
        datasetRef.current,
      );
      if (current.current !== ctrl) return null;
      datasetRef.current = next.dataset;
      setState(next);
      if (manual) {
        const changed = next.dataset?.generatedAt && next.dataset.generatedAt !== prevGen;
        setRefreshNote(tr(langRef.current, changed ? 'refresh.updated' : 'refresh.unchanged'));
      }
      return next;
    } catch {
      // A superseded request was aborted on purpose; any other failure must not leave the skeleton forever.
      if (!ctrl.signal.aborted && current.current === ctrl)
        setState((prev) =>
          prev.dataset
            ? { ...prev, stale: true, errorCode: 'NETWORK_ERROR' }
            : { status: 'error', dataset: null, stale: false, errorCode: 'NETWORK_ERROR' },
        );
      return null;
    } finally {
      if (manual && current.current === ctrl) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    // Controlled refresh (never a tight loop): visible tab only, one request at a time (a newer one
    // aborts the older), exponential backoff after failures. Manual refresh remains available.
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const run = async (delay: number): Promise<void> => {
      const hidden = typeof document !== 'undefined' && document.hidden;
      const next = hidden ? null : await load();
      if (stopped || IS_PREVIEW) return;
      const wait = hidden ? POLL_BASE_MS : nextPollDelay(delay, next);
      timer = setTimeout(() => void run(wait), wait);
    };
    void run(POLL_BASE_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
      current.current?.abort();
    };
  }, [load]);

  return (
    <AppShell
      onRefresh={() => void load(true)}
      refreshing={refreshing}
      refreshNote={refreshNote}
      status={
        state.dataset && (
          <SyncStatus lang={filters.lang} dataset={state.dataset} cached={state.stale} />
        )
      }
    >
      <div className="space-y-4">
        {state.dataset?.synthetic && <StateBanner lang={filters.lang} kind="preview" />}
        {state.dataset &&
          !state.dataset.synthetic &&
          typeof window !== 'undefined' &&
          window.location.hostname === '127.0.0.1' && (
            <StateBanner lang={filters.lang} kind="localReal" />
          )}
        {state.stale && <StateBanner lang={filters.lang} kind="stale" detail={state.errorCode} />}
        {state.status === 'loading' && (
          <>
            <StateBanner lang={filters.lang} kind="loading" />
            <DashboardSkeleton />
          </>
        )}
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
                period={filters.ovp}
                onPeriodChange={(ovp) => updateFilters({ ovp })}
              />
            )}
            {filters.area === 'activity' && (
              <ActivityPage
                dataset={state.dataset}
                filters={filters}
                onChange={updateFilters}
                exportControl={<ExportMenu dataset={state.dataset} filters={filters} />}
              />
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
