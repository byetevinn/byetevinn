/** Minimal authored geometric flags supplementing localized language labels (no external assets). */
export function BrFlag({ className = 'h-3.5 w-5 shrink-0 rounded-[2px]' }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 14" className={className} aria-hidden="true">
      <rect width="20" height="14" rx="1.5" fill="#009b3a" />
      <polygon points="10,2 18,7 10,12 2,7" fill="#fedf00" />
      <circle cx="10" cy="7" r="2.8" fill="#002776" />
    </svg>
  );
}

export function UsFlag({ className = 'h-3.5 w-5 shrink-0 rounded-[2px]' }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 14" className={className} aria-hidden="true">
      <rect width="20" height="14" rx="1.5" fill="#ffffff" />
      <rect y="0" width="20" height="2" fill="#b22234" />
      <rect y="4" width="20" height="2" fill="#b22234" />
      <rect y="8" width="20" height="2" fill="#b22234" />
      <rect y="12" width="20" height="2" fill="#b22234" />
      <rect width="9" height="8" rx="1" fill="#3c3b6e" />
    </svg>
  );
}
