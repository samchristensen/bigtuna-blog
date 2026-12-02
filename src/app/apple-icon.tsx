import { ImageResponse } from "next/og";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

/** Home-screen icon: the icon.svg mark in the light-theme accent on the light background (iOS masks the corners). */
export default function AppleIcon() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#faf8f4" }}>
        <svg width="116" height="116" viewBox="0 0 32 32">
          <path fill="#c2410c" d="M16 2a14 14 0 0 1 14 14 14 14 0 0 1-14 14H6q-4 0-4-4V16A14 14 0 0 1 16 2z" />
        </svg>
      </div>
    ),
    size,
  );
}
