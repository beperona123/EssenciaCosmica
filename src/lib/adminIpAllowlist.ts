import { normalizeIp } from '@/lib/normalizeIp';

/**
 * `admin-ip-allowlist`: defense-in-depth IP gate in front of every admin
 * surface — never a substitute for the session/role/credential checks that
 * follow it. Reads `process.env.ADMIN_IP_ALLOWLIST` fresh on each call (no
 * module-level caching), so env-var-mutating test setups stay simple.
 *
 * Fails closed: an unset, empty, or all-whitespace allowlist denies every IP,
 * in every environment — including a fresh local dev clone.
 *
 * Both the checked IP and every allowlist entry are run through `normalizeIp`
 * before comparing, so e.g. `::ffff:127.0.0.1` (what a self-hosted Next.js
 * server actually reports for IPv4 loopback — see normalize-ip.ts) matches a
 * plain `127.0.0.1` allowlist entry. Still no CIDR ranges, no multi-hop
 * `x-forwarded-for` parsing.
 */
export function isAllowedAdminIp(ip: string): boolean {
  const raw = process.env.ADMIN_IP_ALLOWLIST;
  if (!raw) return false;

  const allowed = raw
    .split(',')
    .map((entry) => normalizeIp(entry.trim()))
    .filter((entry) => entry.length > 0);

  return allowed.includes(normalizeIp(ip));
}
