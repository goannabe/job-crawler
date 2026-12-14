import { BRAND_GREEN } from "@/lib/site";

const COLUMNS = [10, 26, 42];
const CARDS = [
  [12, 14],
  [12, 26],
  [12, 38],
  [28, 14],
  [28, 26],
];

export function BrandMark({ size, className }: { size: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className={className} aria-hidden="true">
      <rect width="64" height="64" rx="14" fill={BRAND_GREEN} />
      {COLUMNS.map((x) => (
        <rect key={x} x={x} y="11" width="12" height="42" rx="4" fill="#fff" fillOpacity="0.22" />
      ))}
      {CARDS.map(([x, y]) => (
        <rect key={`${x}-${y}`} x={x} y={y} width="8" height="9" rx="2" fill="#fff" />
      ))}
      <path
        d="M44 19.5l3 3 5.5-6"
        fill="none"
        stroke="#fff"
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
