import type { NextConfig } from "next";
import fs from "node:fs";
import path from "node:path";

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
  // Next 16 dev logs Server Action arguments by default (logging.serverFunctions), which
  // leaks sensitive inputs (CPF, passwords, etc.). Turned off via serverFunctions: false (log-hygiene D3).
  logging: {
    incomingRequests: { ignore: [/^\/api\/webhooks\//] },
    serverFunctions: false,
  },
  // Next.js 16 Cache Components ('use cache', cacheTag, cacheLife).
  // Request-time fill for dynamic data, tag-based invalidation, and React Activity.
  cacheComponents: true,
  cacheHandlers: {
    default: require.resolve('./src/lib/cache/cacheHandler.ts'),
  },
  cacheLife: {
    storefront: {
      stale: 300, // 5 minutes
      revalidate: 900, // 15 minutes
      expire: 3600, // 1 hour max lifetime
    },
  },
  // Order emails sent before `profile-routes-and-order-payment` link to `/pedido/<id>`
  // (customer-order-lifecycle "Legacy order links redirect to the order page"). Done here, in the
  // routing layer, not with `redirect()` in a server component: a redirect thrown while React
  // streams a page under the animated customer template intermittently crashed the render
  // ("Aborted, errored or already flushed boundaries ...") and hung the request for minutes.
  // Permanent (308): the legacy URL never comes back, and old emails keep working.
  async redirects() {
    return [{ source: '/pedido/:id', destination: '/perfil/pedidos/:id', permanent: true }];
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

export default nextConfig;
