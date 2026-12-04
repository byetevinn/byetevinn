import { AlertTriangle, Info, Loader2 } from 'lucide-react';
import { errorText, tr, type Lang } from '../i18n/i18n.js';

interface StateBannerProps {
  lang: Lang;
  kind: 'loading' | 'empty' | 'error' | 'blocked' | 'stale' | 'preview' | 'localReal' | 'info';
  detail?: string | null;
}

export function StateBanner({ lang, kind, detail }: StateBannerProps) {
  const isAlert = kind === 'error' || kind === 'stale' || kind === 'blocked';
  const color =
    kind === 'error' || kind === 'blocked'
      ? 'var(--danger)'
      : kind === 'stale' || kind === 'preview'
        ? 'var(--warning)'
        : 'var(--institutional)';
  const key =
    kind === 'loading'
      ? 'state.loading'
      : kind === 'empty'
        ? 'state.empty'
        : kind === 'error'
          ? 'state.error'
          : kind === 'blocked'
            ? 'state.blocked'
            : kind === 'stale'
              ? 'state.stale'
              : kind === 'preview'
                ? 'state.preview'
                : kind === 'localReal'
                  ? 'state.localReal'
                  : 'state.dailyUnavailable';

  const isPreview = kind === 'preview';
  return (
    <div
      role={isAlert ? 'alert' : 'status'}
      className={`flex items-center gap-2 rounded-lg border px-3 ${isPreview ? 'py-2 text-xs' : 'py-2.5 text-sm'}`}
      style={{
        backgroundColor: 'var(--surface)',
        borderColor: isPreview ? 'var(--border)' : color,
        color: isPreview ? 'var(--text-muted)' : 'var(--text)',
      }}
    >
      {kind === 'loading' ? (
        <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
      ) : isAlert || kind === 'preview' ? (
        <AlertTriangle className="h-4 w-4 shrink-0" style={{ color }} aria-hidden="true" />
      ) : (
        <Info className="h-4 w-4 shrink-0" style={{ color }} aria-hidden="true" />
      )}
      <span>
        {tr(lang, key)}
        {detail ? ` (${errorText(lang, detail)})` : ''}
      </span>
    </div>
  );
}
