import { normalizeIp } from './normalizeIp';

describe('normalizeIp', () => {
  it('passes a plain IPv4 address through unchanged', () => {
    expect(normalizeIp('127.0.0.1')).toBe('127.0.0.1');
  });

  it('strips leading zeros from IPv4 octets', () => {
    expect(normalizeIp('127.000.0.001')).toBe('127.0.0.1');
  });

  it('strips a trailing port from a plain IPv4 address', () => {
    expect(normalizeIp('127.0.0.1:54321')).toBe('127.0.0.1');
  });

  it('trims surrounding whitespace', () => {
    expect(normalizeIp('  127.0.0.1  ')).toBe('127.0.0.1');
  });

  it('unwraps an IPv4-mapped IPv6 address (dotted form)', () => {
    expect(normalizeIp('::ffff:127.0.0.1')).toBe('127.0.0.1');
  });

  it('unwraps an IPv4-mapped IPv6 address regardless of case', () => {
    expect(normalizeIp('::FFFF:127.0.0.1')).toBe('127.0.0.1');
  });

  it('unwraps an IPv4-compatible IPv6 address with no "ffff" segment', () => {
    expect(normalizeIp('::127.0.0.1')).toBe('127.0.0.1');
  });

  it('unwraps an IPv4-mapped IPv6 address (hex-group form)', () => {
    // 0x7f00 = 127.0, 0x1 = 0.1
    expect(normalizeIp('::ffff:7f00:1')).toBe('127.0.0.1');
  });

  it('strips brackets and a port from a bracketed IPv6 address', () => {
    expect(normalizeIp('[::1]:3000')).toBe('::1');
  });

  it('strips brackets from a bracketed IPv6 address with no port', () => {
    expect(normalizeIp('[2001:db8::1]')).toBe('2001:db8::1');
  });

  it('lowercases IPv6 hex digits', () => {
    expect(normalizeIp('2001:DB8::1')).toBe('2001:db8::1');
  });

  it('canonicalizes a fully-expanded IPv6 address with leading zeros', () => {
    expect(normalizeIp('2001:0db8:0000:0000:0000:0000:0000:0001')).toBe('2001:db8::1');
  });

  it('canonicalizes the fully-expanded loopback address', () => {
    expect(normalizeIp('0:0:0:0:0:0:0:1')).toBe('::1');
  });

  it('canonicalizes the fully-expanded unspecified address', () => {
    expect(normalizeIp('0:0:0:0:0:0:0:0')).toBe('::');
  });

  it('is idempotent on an already-canonical IPv6 address', () => {
    expect(normalizeIp('::1')).toBe('::1');
    expect(normalizeIp('2001:db8::1')).toBe('2001:db8::1');
  });

  it('passes a non-IP string through trimmed but otherwise unchanged', () => {
    expect(normalizeIp('  not-an-ip  ')).toBe('not-an-ip');
  });

  // The entire 127.0.0.0/8 block is reserved as IPv4 loopback (RFC 5735) — not
  // just 127.0.0.1. A real observed case: this sandbox's headless Chromium
  // reports an arbitrary address in that block (e.g. "127.1.71.247") as the
  // connecting IP for "localhost", not the conventional 127.0.0.1.
  it('canonicalizes any 127.0.0.0/8 address to 127.0.0.1', () => {
    expect(normalizeIp('127.1.71.247')).toBe('127.0.0.1');
    expect(normalizeIp('127.255.255.255')).toBe('127.0.0.1');
    expect(normalizeIp('127.0.0.2')).toBe('127.0.0.1');
  });

  it('canonicalizes an IPv4-mapped IPv6 address anywhere in 127.0.0.0/8', () => {
    expect(normalizeIp('::ffff:127.1.71.247')).toBe('127.0.0.1');
  });

  it('does not touch IPv4 addresses outside 127.0.0.0/8', () => {
    expect(normalizeIp('192.168.1.5')).toBe('192.168.1.5');
    expect(normalizeIp('203.0.113.5')).toBe('203.0.113.5');
  });
});
