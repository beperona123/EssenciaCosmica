import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // e2e's webServer runs a production `next build && next start` (see
  // playwright.config.ts) alongside `next dev` in the same devcontainer.
  // Without this, both write to `.next` and clobber each other's build cache.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  webpack: (config) => {
    config.module.rules.push({
      test: /\.svg$/,
      use: ["@svgr/webpack"],
    });

    // Dev-mode polling is configured via WATCHPACK_POLLING in
    // docker-compose.yml, not here — see
    // openspec/changes/devcontainer-resource-guardrails/design.md decision 3
    // for why this file no longer sets its own watchOptions.poll.
    return config
  },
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
