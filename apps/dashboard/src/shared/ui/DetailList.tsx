export interface DetailRow {
  label: string;
  value: string;
}

/** Label/value list used inside detail popovers (period, coverage, synchronization). */
export function DetailList({ rows }: { rows: readonly DetailRow[] }) {
  return (
    <dl className="space-y-1">
      {rows.map((r) => (
        <div key={r.label}>
          <dt style={{ color: 'var(--text-muted)' }}>{r.label}</dt>
          <dd className="tabular-nums">{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}
