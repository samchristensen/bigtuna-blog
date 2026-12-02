import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // Lets parallel dev servers / builds use separate output dirs (default: .next).
  distDir: process.env.NEXT_DIST_DIR || ".next",
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
