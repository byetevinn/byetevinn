import type { ReactNode } from 'react';

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  title?: string;
  icon?: ReactNode;
}

interface SegmentedControlProps<T extends string> {
  label: string;
  value: T;
  options: readonly SegmentOption<T>[];
  onChange: (value: T) => void;
  compact?: boolean;
}

/** Accessible segmented control with animated sliding active indicator (transform/opacity, 180ms). */
export function SegmentedControl<T extends string>({
  label,
  value,
  options,
  onChange,
  compact = false,
}: SegmentedControlProps<T>) {
  const activeIdx = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="relative inline-grid rounded-md border p-0.5"
      style={{
        gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))`,
        backgroundColor: 'var(--bg)',
        borderColor: 'var(--border)',
      }}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0.5 top-0.5 left-0.5 rounded-[4px] border"
        style={{
          width: `calc((100% - 4px) / ${options.length})`,
          transform: `translateX(${activeIdx * 100}%)`,
          transition:
            'transform var(--dur-theme) var(--ease-out), opacity var(--dur-theme) var(--ease-out)',
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--border)',
        }}
      />
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={opt.title ?? opt.label}
            title={opt.title ?? opt.label}
            onClick={() => onChange(opt.value)}
            className="relative z-10 inline-flex items-center justify-center gap-1.5 rounded-[4px] px-2.5 py-1 text-xs font-medium whitespace-nowrap"
            style={{
              minHeight: compact ? '30px' : '32px',
              minWidth: compact ? '86px' : undefined,
              color: active ? 'var(--text)' : 'var(--text-muted)',
              transition: 'color var(--dur-hover) var(--ease-out)',
            }}
          >
            {opt.icon}
            <span className={compact && opt.icon ? 'hidden lg:inline' : ''}>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
