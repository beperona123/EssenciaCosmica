import { normalizeIp } from '@/lib/normalizeIp';

/**
 * Gate de IP em profundidade para superfícies admin (fail-closed quando `ADMIN_IP_ALLOWLIST` está vazia).
 * Lê `process.env.ADMIN_IP_ALLOWLIST` sem cache e faz matching CIDR em bytes puros (sem `node:net`) para rodar no Edge runtime do `proxy.ts`.
 * Entradas CIDR malformadas ou mais amplas que `/8` (IPv4) ou `/16` (IPv6) são ignoradas sem lançar erro.
 */

// Bytes big-endian (4 IPv4, 16 IPv6) porque o target do tsconfig não habilita BigInt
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
  // Converte sufixo IPv4 embutido (::ffff:1.2.3.4) em dois grupos hexadecimais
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
  // Trata ::ffff:a.b.c.d de sockets dual-stack como IPv4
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

function parseCidr(entry: string): CidrRange | null {
  const parts = entry.split('/');
  if (parts.length !== 2 || !PREFIX_RE.test(parts[1])) return null;
  const base = parseIp(parts[0]);
  if (!base) return null;
  const prefix = Number(parts[1]);
  // Rejeita base IPv4-mapped em CIDR porque o prefixo IPv6 ficaria deslocado em 96 bits
  if (parts[0].includes(':') && base.bits === 32) return null;
  // Pisos evitam que erro de digitação (/1, /3) libere faixas enormes da internet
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
  // Normaliza antes para o caminho CIDR classificar formas IPv4-mapped igual ao match exato
  const client = parseIp(exact);

  return entries.some((entry) => {
    if (!entry.includes('/')) return normalizeIp(entry) === exact;
    if (!client) return false;
    const range = parseCidr(entry);
    return range !== null && inRange(client, range);
  });
}
