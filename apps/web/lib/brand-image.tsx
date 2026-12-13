import { ImageResponse } from "next/og";
import { BRAND_GREEN, BRAND_GREEN_DARK, SITE_DESCRIPTION, SITE_NAME } from "@/lib/site";

export function BrandMark({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64">
      <rect width="64" height="64" rx="14" fill={BRAND_GREEN} />
      <path
        d="M24 20v-3a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v3"
        fill="none"
        stroke="#fff"
        strokeWidth="4"
        strokeLinecap="round"
      />
      <rect x="9" y="20" width="46" height="32" rx="5" fill="#fff" />
      <path d="M9 33h46" stroke={BRAND_GREEN} strokeWidth="3" />
      <circle
        cx="35"
        cy="37"
        r="11"
        fill={BRAND_GREEN}
        fillOpacity="0.15"
        stroke={BRAND_GREEN}
        strokeWidth="4.5"
      />
      <path d="M43 45l9 9" stroke={BRAND_GREEN} strokeWidth="5.5" strokeLinecap="round" />
    </svg>
  );
}

export function socialImage(): ImageResponse {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        padding: 90,
        background: "#eefbf6",
        borderBottom: `24px solid ${BRAND_GREEN}`,
        color: "#111827",
      }}
    >
      <div style={{ display: "flex" }}>
        <BrandMark size={140} />
      </div>
      <div
        style={{
          display: "flex",
          fontSize: 84,
          fontWeight: 700,
          marginTop: 40,
          color: BRAND_GREEN_DARK,
        }}
      >
        {SITE_NAME}
      </div>
      <div style={{ display: "flex", fontSize: 38, marginTop: 20, color: "#374151" }}>
        {SITE_DESCRIPTION}
      </div>
    </div>,
    { width: 1200, height: 630 },
  );
}

export function appleIcon(size: number): ImageResponse {
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex" }}>
      <BrandMark size={size} />
    </div>,
    { width: size, height: size },
  );
}
