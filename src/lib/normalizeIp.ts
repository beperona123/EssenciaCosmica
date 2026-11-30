/**
 * Canonicalizes an IP address string so equivalent textual representations of
 * the same address compare equal with plain `===`. Written for
 * `admin-ip-allowlist`, whose exact-match check turned out to need this: on a
 * self-hosted `next start`/`next dev` server (no reverse proxy in front),
 * Next.js's own `base-server.js` unconditionally backfills `x-forwarded-for`
 * from `req.socket.remoteAddress` whenever the header is otherwise absent —
 * and a default (dual-stack) `.listen(port)` reports IPv4 loopback as the
 * IPv4-mapped IPv6 form `::ffff:127.0.0.1`, not `127.0.0.1`. Plain string
 * equality never matched in that (very common) topology.
 *
 * Handles, in order:
 *  - surrounding whitespace
 *  - a bracketed host, with or without a trailing port (`"[::1]:3000"`)
 *  - a trailing port on a bare IPv4 address (`"127.0.0.1:3000"`) — never
 *    attempted on unbracketed IPv6, whose own colons make that ambiguous
 *  - IPv4 octets with leading zeros (`"127.000.0.001"`)
 *  - any IPv4 address in `127.0.0.0/8` (the entire block is reserved as
 *    loopback by RFC 5735, not just `127.0.0.1` — this sandbox's headless
 *    Chromium was observed reporting `127.1.71.247` for a "localhost"
 *    connection) collapsed to the canonical `127.0.0.1`
 *  - IPv4-mapped/compatible IPv6, both the dotted (`"::ffff:1.2.3.4"`) and
 *    hex-group (`"::ffff:102:304"`) forms, unwrapped back to plain IPv4
 *    (and through the same 127.0.0.0/8 collapsing)
 *  - general IPv6: lowercased, re-expanded, and re-compressed to its
 *    canonical (RFC 5952) shortened form, so e.g. `"2001:DB8::1"` and
 *    `"2001:0db8:0000::0001"` compare equal
 *
 * Not a general-purpose IP library: no multi-hop `x-forwarded-for` list parsing
 * (a non-goal — see design.md). Configurable CIDR matching lives in
 * `isAllowedAdminIp` (`adminIpAllowlist.ts`), which does not use this function
 * for range entries. The 127.0.0.0/8 collapsing above isn't an exception to that: no
 * range is configurable or arbitrary — it's one fixed, RFC-defined block,
 * collapsed because every address in it means exactly the same thing (this
 * machine), not because we're matching a range for security purposes.
 * Anything that isn't a recognizable IP shape is returned trimmed but
 * otherwise unchanged, so an oddly-configured allowlist entry still
 * exact-matches itself.
 */

const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const IPV4_WITH_PORT_RE = /^(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}):\d+$/;
const BRACKETED_RE = /^\[([^\]]+)\](?::\d+)?$/;
const MAPPED_DOTTED_RE = /^::(?:ffff:)?(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/;
const MAPPED_HEX_RE = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/;
const IPV6_GROUP_RE = /^[0-9a-f]{1,4}$/;

function normalizeIPv4(addr: string): string | null {
  const match = IPV4_RE.exec(addr);
  if (!match) return null;
  const octets = match.slice(1, 5).map(Number);
  if (octets.some((o) => o < 0 || o > 255)) return null;
  // The entire 127.0.0.0/8 block is reserved as IPv4 loopback (RFC 5735), not
  // just 127.0.0.1 — a real observed case: this sandbox's headless Chromium
  // reports an arbitrary address in that block as the connecting IP for
  // "localhost". Collapsing the whole block to one canonical address isn't a
  // range/CIDR *matching* feature (nothing here is configurable or general
  // beyond this one fixed, RFC-defined block) — it's recognizing that these
  // addresses all mean exactly the same thing: this machine.
  if (octets[0] === 127) return '127.0.0.1';
  return octets.join('.');
}

function hexGroupsToIPv4(hi: string, lo: string): string | null {
  if (hi.length > 4 || lo.length > 4) return null;
  const hiNum = parseInt(hi, 16);
  const loNum = parseInt(lo, 16);
  if (Number.isNaN(hiNum) || Number.isNaN(loNum)) return null;
  return [(hiNum >> 8) & 0xff, hiNum & 0xff, (loNum >> 8) & 0xff, loNum & 0xff].join('.');
}

/** RFC 5952: shorten the longest run of consecutive zero groups (length >= 2), leftmost on a tie. */
function compressIPv6Groups(groups: string[]): string {
  let bestStart = -1;
  let bestLen = 0;
  let curStart = -1;
  let curLen = 0;
  for (let i = 0; i < groups.length; i++) {
    if (groups[i] === '0') {
      if (curStart === -1) curStart = i;
      curLen++;
      if (curLen > bestLen) {
        bestLen = curLen;
        bestStart = curStart;
      }
    } else {
      curStart = -1;
      curLen = 0;
    }
  }
  if (bestLen < 2) return groups.join(':');
  const head = groups.slice(0, bestStart);
  const tail = groups.slice(bestStart + bestLen);
  return `${head.join(':')}::${tail.join(':')}`;
}

function canonicalizeIPv6(addr: string): string {
  if ((addr.match(/::/g) || []).length > 1) return addr; // malformed — compare as-is

  const hasElision = addr.includes('::');
  const sides = hasElision ? addr.split('::') : [addr];
  const head = sides[0] ? sides[0].split(':').filter(Boolean) : [];
  const tail = hasElision && sides[1] ? sides[1].split(':').filter(Boolean) : [];

  if (!hasElision) {
    if (head.length !== 8 || head.some((g) => !IPV6_GROUP_RE.test(g))) return addr;
    return compressIPv6Groups(head.map((g) => parseInt(g, 16).toString(16)));
  }

  const known = [...head, ...tail];
  if (known.length > 7 || known.some((g) => !IPV6_GROUP_RE.test(g))) return addr;
  const missing = 8 - known.length;
  const groups = [
    ...head.map((g) => parseInt(g, 16).toString(16)),
    ...new Array(missing).fill('0'),
    ...tail.map((g) => parseInt(g, 16).toString(16)),
  ];
  return compressIPv6Groups(groups);
}

export function normalizeIp(input: string): string {
  let ip = input.trim();
  if (!ip) return ip;

  const bracketed = BRACKETED_RE.exec(ip);
  if (bracketed) {
    ip = bracketed[1];
  } else {
    const withPort = IPV4_WITH_PORT_RE.exec(ip);
    if (withPort) ip = withPort[1];
  }

  const plainIPv4 = normalizeIPv4(ip);
  if (plainIPv4) return plainIPv4;

  if (!ip.includes(':')) return ip; // not a recognizable IP — compare as-is

  ip = ip.toLowerCase();

  const mappedDotted = MAPPED_DOTTED_RE.exec(ip);
  if (mappedDotted) {
    const v4 = normalizeIPv4(mappedDotted[1]);
    if (v4) return v4;
  }

  const mappedHex = MAPPED_HEX_RE.exec(ip);
  if (mappedHex) {
    const v4 = hexGroupsToIPv4(mappedHex[1], mappedHex[2]);
    if (v4) return v4;
  }

  return canonicalizeIPv6(ip);
}
