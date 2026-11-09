import { executeRawUnsafe } from './raw-sql';

/**
 * The storefront gate (`src/proxy.ts`) sends visitors from non-allowlisted IPs
 * to /em-breve until the store is launched, and reads the launch flag through
 * StoreConfigService's 30s in-process cache — a cache an SQL write (or the
 * admin API, which runs in another bundle) can't bust. Specs that drive the
 * storefront from a fake `x-forwarded-for` therefore need the store launched
 * AND the running server to have noticed it.
 */
const EXTERNAL_IP = '203.0.113.77';
const GATE_WAIT_MS = 45_000;

/**
 * Flips the launch flag. The app seeds the StoreConfig row with its defaults
 * on first read, so one request first guarantees the row exists (an INSERT
 * here would have to duplicate those defaults).
 */
export async function setStoreLaunched(baseURL: string, isLaunched: boolean): Promise<void> {
  await fetch(`${baseURL}/`, { redirect: 'manual' });
  await executeRawUnsafe(`
    UPDATE "StoreConfig"
    SET "isLaunched" = ${isLaunched}, "launchedAt" = ${isLaunched ? 'NOW()' : 'NULL'}, "updatedAt" = NOW()
    WHERE id = 'store';
  `);
}

/** Resolves once an external visitor's `/` is (or is not) sent to /em-breve. */
export async function waitForStorefrontGate(baseURL: string, isLaunched: boolean): Promise<void> {
  const deadline = Date.now() + GATE_WAIT_MS;
  let last = '';
  while (Date.now() < deadline) {
    const res = await fetch(`${baseURL}/`, { redirect: 'manual', headers: { 'x-forwarded-for': EXTERNAL_IP } });
    const gated = (res.headers.get('location') ?? '').includes('/em-breve');
    last = `${res.status} ${res.headers.get('location') ?? ''}`;
    if (gated !== isLaunched) return;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`Storefront gate never reflected isLaunched=${isLaunched} within ${GATE_WAIT_MS}ms (last: ${last})`);
}
