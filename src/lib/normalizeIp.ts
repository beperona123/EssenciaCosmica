/**
 * Canoniza endereços IP para comparação exata com `===` na allowlist admin (sockets dual-stack do Next.js reportam loopback como `::ffff:127.0.0.1`).
 * Desembrulha portas, formas IPv4-mapped/compatible, colapsa `127.0.0.0/8` para `127.0.0.1` (RFC 5735) e aplica compressão RFC 5952 em IPv6; entradas não reconhecidas retornam intactas.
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
  // Bloco inteiro 127.0.0.0/8 é loopback (RFC 5735), incluindo IPs como 127.1.x.x usados por Chromium headless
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

// RFC 5952: comprime a maior sequência de zeros consecutivos (>= 2), desempatando pela esquerda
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
  if ((addr.match(/::/g) || []).length > 1) return addr;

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

  if (!ip.includes(':')) return ip;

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
