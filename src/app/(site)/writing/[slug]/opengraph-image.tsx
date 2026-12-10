import { ImageResponse } from "next/og";
import { FISH_PATH } from "@/components/mark";
import { siteDescription, siteTitle } from "@/content/site";
import { getPostBySlug } from "@/lib/posts";

export const alt = siteTitle;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// Site colors (globals.css, dark theme). ImageResponse cannot read CSS variables.
const BG = "#151412";
const FG = "#ece8e0";
const MUTED = "#928b80";
const ACCENT = "#46f27d";

/**
 * Link-preview card. The title comes from getPostBySlug(slug, null), the anonymous read, so a
 * private, draft or missing slug gets the generic site card and its title is never rendered.
 */
export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const post = await getPostBySlug(slug, null);
  const title = post?.title ?? siteTitle;
  const subtitle = post ? post.description : siteDescription;

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: BG, color: FG, padding: 80 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 16, fontSize: 32, fontWeight: 600 }}>
          <svg width="30" height="30" viewBox="0 0 64 64"><path fill={FG} d={FISH_PATH} /></svg>
          bigtuna.dev
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
          <div style={{ fontSize: title.length > 60 ? 56 : 72, fontWeight: 700, lineHeight: 1.1, letterSpacing: -2, display: "flex" }}>{title.slice(0, 120)}</div>
          {subtitle && <div style={{ fontSize: 32, color: MUTED, lineHeight: 1.35, display: "flex" }}>{subtitle.slice(0, 160)}</div>}
        </div>
        <div style={{ display: "flex", height: 6, width: 120, background: ACCENT }} />
      </div>
    ),
    // Short: the card shows the title, so a post made private or deleted must drop out of shared caches fast.
    { ...size, headers: { "Cache-Control": "public, max-age=60" } },
  );
}
