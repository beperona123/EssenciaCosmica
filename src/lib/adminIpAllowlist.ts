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
 * Entries are comma-separated and may be:
 *  - exact IPs, compared after `normalizeIp` (so `::ffff:127.0.0.1` matches a
 *    plain `127.0.0.1` entry), or
 *  - CIDR ranges (`203.0.113.0/24`, `2804:1b3::/32`) for ISPs that rotate the
 *    whole address inside a prefix. Matched with pure byte/bit math (no
 *    `node:net`) because `proxy.ts` runs in the Edge runtime. IPv4-mapped
 *    IPv6 client IPs are matched as IPv4.
 *
 * A malformed CIDR entry (bad address, prefix non-numeric/out of range, or
 * shorter than /8 (IPv4) or /16 (IPv6), which would allow a huge slice of the
 * internet) is skipped and never throws, so
 * it can only ever narrow access. Still no multi-hop `x-forwarded-for` parsing.
 */

/** Address as big-endian bytes (4 for IPv4, 16 for IPv6): the tsconfig target has no BigInt. */
type ParsedIp = { bits: 32 | 128; bytes: number[] };

const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const IPV6_GROUP_RE = /^[0-9a-f]{1,4}$/;
const BRACKETED_RE = /^\[([^\]]+)\](?::\d+)?$/;
const IPV4_WITH_PORT_RE = /^(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}):\d+$/;
const PREFIX_RE = /^\d{1,3}$/;
const MIN_IPV4_PREFIX = 8;
const MIN_IPV6_PREFIX = 16;

function parseIPv4(addr: string): ParsedIp | null {
  const match = IPV4_RE.exec(addr);
  if (!match) return null;
  const bytes = match.slice(1, 5).map(Number);
  if (bytes.some((octet) => octet > 255)) return null;
  return { bits: 32, bytes };
}

function parseIPv6(addr: string): ParsedIp | null {
  let text = addr.toLowerCase();
  // Embedded dotted IPv4 tail (`::ffff:1.2.3.4`) becomes two hex groups.
  if (text.includes('.')) {
    const lastColon = text.lastIndexOf(':');
    const v4 = parseIPv4(text.slice(lastColon + 1));
    if (!v4) return null;
    const hi = (v4.bytes[0] * 256 + v4.bytes[1]).toString(16);
    const lo = (v4.bytes[2] * 256 + v4.bytes[3]).toString(16);
    text = `${text.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const halves = text.split('::');
  if (halves.length > 2) return null;
  const toGroups = (part: string) => (part === '' ? [] : part.split(':'));
  const head = toGroups(halves[0]);
  const tail = halves.length === 2 ? toGroups(halves[1]) : [];
  if ([...head, ...tail].some((g) => !IPV6_GROUP_RE.test(g))) return null;

  let groups: string[];
  if (halves.length === 2) {
    const missing = 8 - head.length - tail.length;
    if (missing < 1) return null;
    groups = [...head, ...new Array<string>(missing).fill('0'), ...tail];
  } else {
    if (head.length !== 8) return null;
    groups = head;
  }

  const bytes = groups.flatMap((g) => {
    const n = parseInt(g, 16);
    return [n >> 8, n & 0xff];
  });
  // `::ffff:a.b.c.d` is an IPv4 client reported through a dual-stack socket.
  const mapped = bytes.slice(0, 10).every((b) => b === 0) && bytes[10] === 0xff && bytes[11] === 0xff;
  if (mapped) return { bits: 32, bytes: bytes.slice(12) };
  return { bits: 128, bytes };
}

function parseIp(input: string): ParsedIp | null {
  let ip = input.trim();
  const bracketed = BRACKETED_RE.exec(ip);
  if (bracketed) {
    ip = bracketed[1];
  } else {
    const withPort = IPV4_WITH_PORT_RE.exec(ip);
    if (withPort) ip = withPort[1];
  }
  if (!ip) return null;
  return ip.includes(':') ? parseIPv6(ip) : parseIPv4(ip);
}

type CidrRange = ParsedIp & { prefix: number };

/** Returns null for anything that is not a well-formed CIDR entry with a sane prefix length. */
function parseCidr(entry: string): CidrRange | null {
  const parts = entry.split('/');
  if (parts.length !== 2 || !PREFIX_RE.test(parts[1])) return null;
  const base = parseIp(parts[0]);
  if (!base) return null;
  const prefix = Number(parts[1]);
  // An IPv4-mapped base (`::ffff:1.2.3.4/120`) is read as IPv4, so its prefix
  // would be off by 96; refuse that shape rather than guess.
  if (parts[0].includes(':') && base.bits === 32) return null;
  // Floors keep a typo (`/3`, `/1`) from opening a huge slice of the internet:
  // real ISP/office allocations are /8+ for IPv4 and /16+ for IPv6.
  const minPrefix = base.bits === 32 ? MIN_IPV4_PREFIX : MIN_IPV6_PREFIX;
  if (prefix < minPrefix || prefix > base.bits) return null;
  return { ...base, prefix };
}

function inRange(ip: ParsedIp, range: CidrRange): boolean {
  if (ip.bits !== range.bits) return false;
  const fullBytes = Math.floor(range.prefix / 8);
  for (let i = 0; i < fullBytes; i++) {
    if (ip.bytes[i] !== range.bytes[i]) return false;
  }
  const rest = range.prefix % 8;
  if (rest === 0) return true;
  const mask = (0xff << (8 - rest)) & 0xff;
  return (ip.bytes[fullBytes] & mask) === (range.bytes[fullBytes] & mask);
}

/** True when a `/` entry is a CIDR range the allowlist will honor; boot validation uses it (env.ts). */
export function isValidAllowlistCidr(entry: string): boolean {
  return parseCidr(entry.trim()) !== null;
}

export function isAllowedAdminIp(ip: string): boolean {
  const raw = process.env.ADMIN_IP_ALLOWLIST;
  if (!raw) return false;

  const entries = raw
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);

  const exact = normalizeIp(ip);
  // `normalizeIp` first so the CIDR path classifies IPv4-compatible and mapped
  // forms exactly like the exact-match path does.
  const client = parseIp(exact);

  return entries.some((entry) => {
    if (!entry.includes('/')) return normalizeIp(entry) === exact;
    if (!client) return false;
    const range = parseCidr(entry);
    return range !== null && inRange(client, range);
  });
}
