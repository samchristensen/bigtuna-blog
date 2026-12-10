import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";

/*
 * Static Content-Security-Policy, deliberately not a per-request nonce.
 *
 * With `cacheComponents` every page is served as a prerendered static shell plus streamed dynamic
 * holes. A nonce has to be generated per request, but the shell's inline scripts (the RSC payload
 * `self.__next_f.push(...)` chunks, next-themes' no-flash script) are written at build time, so they
 * could never carry it; the Next docs call nonces incompatible with partial prerendering. Hashes do
 * not work either because the inline payload differs per page and per request.
 *
 * Tradeoff: `script-src` needs 'unsafe-inline', so the CSP does not stop an injected inline script.
 * It still blocks scripts, frames, plugins and fetches from any other origin, framing of the site,
 * <base> hijacking and off-site form posts. Our XSS surface is small: post content is Tiptap JSON
 * rendered through React (no raw HTML), comments are plain text. See docs/operations.md.
 *
 * No `upgrade-insecure-requests`: every URL we emit is relative or https (HSTS covers the origin, and
 * img-src/frame-src already refuse plain http), while the directive breaks the local standalone server
 * (`pnpm test:e2e`) over http://localhost (WebKit upgrades the asset requests to https and they fail).
 *
 * Dev only: React needs 'unsafe-eval' for its debugging stacks and HMR uses a websocket.
 * Note that headers() is evaluated by `next build`, so these values are fixed per build.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  // Inline style attributes (Tiptap, next-themes' transition guard) need 'unsafe-inline'.
  "style-src 'self' 'unsafe-inline'",
  // Post images are always same-origin /media uploads (the renderer drops anything else); i.ytimg.com
  // serves the YouTube embed's click-to-play thumbnail.
  "img-src 'self' https://i.ytimg.com data: blob:",
  "font-src 'self'",
  `connect-src 'self'${isDev ? " ws: wss:" : ""}`,
  "frame-src https://www.youtube-nocookie.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Leaves fullscreen, autoplay, encrypted-media, picture-in-picture, accelerometer and gyroscope at
  // their defaults: the YouTube embed delegates those. The microphone is ours only: the writing
  // assistant's talk mode (admin) listens through it; no frame may.
  { key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=(), payment=(), usb=(), browsing-topics=()" },
  // Browsers ignore HSTS over plain http, so it is harmless for the local standalone server.
  ...(isDev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }]),
];

const nextConfig: NextConfig = {
  output: "standalone",
  // Lets parallel dev servers / builds use separate output dirs (default: .next).
  distDir: process.env.NEXT_DIST_DIR || ".next",
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  // `next dev` is viewed through the exe.dev proxy (https://<vm>.exe.xyz:3100), which looks like a
  // cross-origin request to the dev server. Development only; ignored in production.
  allowedDevOrigins: ["*.exe.xyz"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  headers: async () => [
    { source: "/:path*", headers: securityHeaders },
    // The same URL serves Markdown to clients that ask for it (rewrites below).
    { source: "/writing/:slug", headers: [{ key: "Vary", value: "Accept" }] },
  ],
  // The writing list lives on the home page now. Temporary (307) while the layout settles, so browsers
  // do not cache it for good; the fragment (`/writing#tag-rust`) survives the redirect.
  redirects: async () => [{ source: "/writing", destination: "/", permanent: false }],
  // A post as Markdown for agents (app/md/[slug]): at /writing/<slug>.md, and at /writing/<slug> for
  // clients whose Accept header asks for text/markdown. beforeFiles: ahead of the post page's route.
  rewrites: async () => ({
    beforeFiles: [
      { source: "/writing/:slug([a-z0-9-]+)\\.md", destination: "/md/:slug" },
      { source: "/writing/:slug([a-z0-9-]+)", has: [{ type: "header", key: "accept", value: ".*text/markdown.*" }], destination: "/md/:slug" },
    ],
    afterFiles: [],
    fallback: [],
  }),
};

export default nextConfig;
