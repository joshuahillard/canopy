export function CanopyMark({ size = 20, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <path d="M2.5 7.5C8.5 7 12 10.5 12 16.5C6 17 2.5 13.5 2.5 7.5Z" fill="var(--accent-fill)" />
      <path d="M21.5 7.5C15.5 7 12 10.5 12 16.5C18 17 21.5 13.5 21.5 7.5Z" fill="var(--accent-fill)" />
      <path d="M12 1.5C16.2 5.5 16.2 11.5 12 16.5C7.8 11.5 7.8 5.5 12 1.5Z" fill="var(--accent-text)" />
      <rect x="10.4" y="14.5" width="3.2" height="8" rx="1.2" fill="var(--done)" />
    </svg>
  );
}

export function CanopyWordmark() {
  return (
    <span className="flex items-center gap-2">
      <CanopyMark size={20} />
      <span className="text-[15px] font-semibold text-text">Canopy</span>
    </span>
  );
}
