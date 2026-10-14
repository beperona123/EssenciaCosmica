import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // e2e's webServer runs a production `next build && next start` (see
  // playwright.config.ts) alongside `next dev` in the same devcontainer.
  // Without this, both write to `.next` and clobber each other's build cache.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  // Lets a `dev:remote` (remote-preview-access) session's Cloudflare Quick Tunnel
  // origin through Next's dev-only cross-origin protection, which otherwise blocks
  // HMR and the dev error overlay for any Origin other than localhost. `if
  // (development)`-gated inside Next itself, so this has no effect on `next
  // start`/production. Quick Tunnels are always `<random-words>.trycloudflare.com`,
  // so this wildcard covers every future session without a per-run value.
  allowedDevOrigins: ['*.trycloudflare.com'],
  // AbacatePay appends `?webhookSecret=<secret>` to every webhook delivery, so `next dev`'s
  // request log would print the secret. Webhook requests are not logged at all
  // (abacatepay-webhook-signature-verification D7). `next start` logs no requests anyway.
  logging: {
    incomingRequests: { ignore: [/^\/api\/webhooks\//] },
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
