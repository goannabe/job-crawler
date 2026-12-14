import { ImageResponse } from "next/og";
import { BrandMark } from "@/components/brand-mark";
import { BRAND_GREEN, BRAND_GREEN_DARK, SITE_DESCRIPTION, SITE_NAME } from "@/lib/site";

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
