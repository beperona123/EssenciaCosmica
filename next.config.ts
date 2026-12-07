import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";
import fs from "node:fs";
import path from "node:path";
import { mediaRewrites } from "./src/lib/mediaRewrites";
import { buildBaselineSecurityHeaders } from "./src/lib/securityHeaders";

function findWorkspaceRoot(start: string): string {
  let curr = start;
  while (curr !== path.dirname(curr)) {
    const pkg = path.join(curr, 'node_modules', 'next', 'package.json');
    if (fs.existsSync(pkg)) {
      try {
        const real = fs.realpathSync(pkg);
        let realDir = path.dirname(real);
        while (realDir !== path.dirname(realDir)) {
          if (fs.existsSync(path.join(realDir, 'node_modules', 'next'))) {
            let common = curr;
            while (!realDir.startsWith(common) && common !== path.dirname(common)) {
              common = path.dirname(common);
            }
            return common;
          }
          realDir = path.dirname(realDir);
        }
      } catch {
        // Fallback to curr if realpath fails
      }
      return curr;
    }
    curr = path.dirname(curr);
  }
  return start;
}

/** The host of NGROK_DEV_DOMAIN (accepted bare or pasted as a URL), or none when unset. */
function ngrokDevHost(raw: string | undefined): string[] {
  const value = raw?.trim();
  if (!value) return [];
  return [new URL(/^https?:\/\//.test(value) ? value : `https://${value}`).host];
}

const nextConfig: NextConfig = {
  // Suppress Next.js `X-Powered-By` header (`security-headers`, SEC-A13).
  poweredByHeader: false,
  // Standalone output traces the runtime closure into `.next/standalone` for
  // minimal production container images (`Dockerfile.prod`).
  output: 'standalone',
  // e2e's webServer runs a production `next build && next start` (see
  // playwright.config.ts) alongside `next dev` in the same devcontainer.
  // Without this, both write to `.next` and clobber each other's build cache.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  // Lets a `dev:remote` (remote-preview-access) session's ngrok dev domain through
  // Next's dev-only cross-origin protection, which otherwise blocks HMR and the dev
  // error overlay for any Origin other than localhost. `if (development)`-gated inside
  // Next itself, so this has no effect on `next start`/production.
  get allowedDevOrigins() {
    return ngrokDevHost(process.env.NGROK_DEV_DOMAIN);
  },
  // Remote preview only: the image optimizer fetches local sources internally without
  // the visitor's cookies, so the passcode gate (src/proxy.ts) answers it with the
  // /remote-preview redirect and every optimized image breaks. Serve them as-is instead.
  images: {
    // Optimized variants are keyed by source URL + width + quality; product media URLs are unique per
    // upload, so a week of browser/edge caching is safe (the default 4 h refetched every image daily).
    // Unversioned static `/images/*` optimized through `/_next/image` are also cached for 7 days, so
    // replacing a static image asset requires changing its filename.
    minimumCacheTTL: 604800,
    get unoptimized() {
      return process.env.REMOTE_PREVIEW_MODE === '1';
    },
  },
  // AbacatePay appends `?webhookSecret=<secret>` to every webhook delivery, so `next dev`'s
  // request log would print the secret. Webhook requests are not logged at all
  // (abacatepay-webhook-signature-verification D7). `next start` logs no requests anyway.
  // Next 16 dev logs Server Action arguments by default (logging.serverFunctions), which
  // leaks sensitive inputs (CPF, passwords, etc.). Turned off via serverFunctions: false (log-hygiene D3).
  logging: {
    incomingRequests: { ignore: [/^\/api\/webhooks\//] },
    serverFunctions: false,
  },
  experimental: {
    // Next 16.4 removed `turbopackMemoryLimit`. Turbopack (Rust) now bounds its own native memory
    // by evicting it after a snapshot when the system is under pressure (dev sessions).
    turbopackMemoryEviction: 'auto',
  },
  // Next.js 16 Cache Components ('use cache', cacheTag, cacheLife).
  // Request-time fill for dynamic data, tag-based invalidation, and React Activity.
  cacheComponents: true,
  cacheHandlers: {
    default: require.resolve('./src/lib/cache/cacheHandler.ts'),
  },
  // Uploaded product media lives at /media/<sha256>.<ext>, served by CloudFront from the
  // media bucket; in dev only, the same path proxies to the local S3 store
  // (product-media-cdn D3). The app itself never serves /media.
  rewrites: async () => mediaRewrites(process.env),
  // Static public/ assets are unversioned, so we cannot set immutable, but a 1-year TTL is safe:
  // the content is replaced via filename change. Cloudflare respects the origin's Cache-Control
  // when it is longer than the browser TTL, so this also sets the CDN TTL.
  async headers() {
    const YEAR = 'public, max-age=31536000';
    return [
      { source: '/:path*', headers: buildBaselineSecurityHeaders() },
      { source: '/images/:path*', headers: [{ key: 'Cache-Control', value: YEAR }] },
      { source: '/illustrations/:path*', headers: [{ key: 'Cache-Control', value: YEAR }] },
      { source: '/brand/:path*', headers: [{ key: 'Cache-Control', value: YEAR }] },
    ];
  },
  cacheLife: {
    storefront: {
      stale: 300, // 5 minutes
      revalidate: 900, // 15 minutes
      expire: 3600, // 1 hour max lifetime
    },
  },
  turbopack: {
    root: findWorkspaceRoot(__dirname),
    rules: {
      "*.svg": {
        loaders: ["@svgr/webpack"],
        as: "*.js"
      }
    }
  }
};

const sentryConfig = withSentryConfig(nextConfig, {
  sourcemaps: {
    disable: !process.env.SENTRY_AUTH_TOKEN,
  },
  silent: !process.env.CI,
  bundleSizeOptimizations: {
    excludeDebugStatements: true,
    excludeReplayIframe: true,
    excludeReplayShadowDom: true,
    excludeReplayWorker: true,
  },
});

// `withSentryConfig` spreads `nextConfig` (`{ ...incomingUserNextConfigObject }`), which
// flattens top-level getters at import time. Re-attach `allowedDevOrigins` as a getter so
// `NGROK_DEV_DOMAIN` continues to be evaluated dynamically.
Object.defineProperty(sentryConfig, 'allowedDevOrigins', {
  enumerable: true,
  configurable: true,
  get() {
    return ngrokDevHost(process.env.NGROK_DEV_DOMAIN);
  },
});

export default sentryConfig;
