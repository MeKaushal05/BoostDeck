interface BrandMarkProps {
  size?: number;
  className?: string;
}

/**
 * BoostDeck mark (Stacked Deck): three offset deck layers with a volt lime
 * top plate. Flat vector geometry, no gradients or glows.
 */
export function BrandMark({ size = 18, className }: BrandMarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <rect
        x="1"
        y="1"
        width="30"
        height="30"
        rx="7"
        fill="#0F1113"
        stroke="#2C323B"
        strokeWidth="1"
      />
      <path d="M5.5 24H21.5L23.5 20H7.5L5.5 24Z" fill="#7D8896" />
      <path d="M7 18H23L25 14H9L7 18Z" fill="#EEF0F3" />
      <path d="M8.5 12H24.5L26.5 8H10.5L8.5 12Z" fill="#C6F432" />
    </svg>
  );
}
