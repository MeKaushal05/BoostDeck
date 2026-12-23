interface BrandMarkProps {
  size?: number;
  className?: string;
}

/**
 * Original geometric mark for BoostDeck: a stepped instrument dial housing
 * a single volt index bar. No gradients, no glows, flat vector geometry.
 */
export function BrandMark({ size = 18, className }: BrandMarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <rect
        x="2.25"
        y="2.25"
        width="19.5"
        height="19.5"
        rx="4"
        stroke="currentColor"
        strokeWidth="1.75"
        className="text-[var(--line-strong)]"
        fill="var(--raised)"
      />
      <path d="M6.5 16.5L9.5 16.5L13.25 7.5L10.25 7.5L6.5 16.5Z" fill="var(--text)" />
      <path d="M12.25 16.5L15.25 16.5L17.5 11.25L14.5 11.25L12.25 16.5Z" fill="var(--signal)" />
    </svg>
  );
}
