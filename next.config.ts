import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // e2e's webServer runs a production `next build && next start` (see
  // playwright.config.ts) alongside `next dev` in the same devcontainer.
  // Without this, both write to `.next` and clobber each other's build cache.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  turbopack: {
    rules: {
      "*.svg": {
        loaders: ["@svgr/webpack"],
        as: "*.js"
      }
    }
  }
};

export default nextConfig;
