/**
 * Next.js runs `register()` once per server start, before any request is
 * served (`environment-tiers` design D2). The work lives in a Node-only module
 * so the Edge bundle never sees `process.exit`.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { registerNode } = await import('./instrumentation-node');
    await registerNode();
  }
}
