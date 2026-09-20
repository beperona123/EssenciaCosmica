import { isAllowedAdminIp } from './adminIpAllowlist';

const ORIGINAL_ENV = process.env.ADMIN_IP_ALLOWLIST;

afterEach(() => {
  if (ORIGINAL_ENV === undefined) {
    delete process.env.ADMIN_IP_ALLOWLIST;
  } else {
    process.env.ADMIN_IP_ALLOWLIST = ORIGINAL_ENV;
  }
});

describe('isAllowedAdminIp', () => {
  it('allows an IP present in ADMIN_IP_ALLOWLIST', () => {
    process.env.ADMIN_IP_ALLOWLIST = '127.0.0.1,203.0.113.5';
    expect(isAllowedAdminIp('203.0.113.5')).toBe(true);
  });

  it('denies an IP not present in ADMIN_IP_ALLOWLIST', () => {
    process.env.ADMIN_IP_ALLOWLIST = '127.0.0.1,203.0.113.5';
    expect(isAllowedAdminIp('10.0.0.1')).toBe(false);
  });

  it('denies everything when the var is unset', () => {
    delete process.env.ADMIN_IP_ALLOWLIST;
    expect(isAllowedAdminIp('127.0.0.1')).toBe(false);
  });

  it('denies everything when the var is an empty string', () => {
    process.env.ADMIN_IP_ALLOWLIST = '';
    expect(isAllowedAdminIp('127.0.0.1')).toBe(false);
  });

  it('denies everything when the var is all whitespace', () => {
    process.env.ADMIN_IP_ALLOWLIST = '   ';
    expect(isAllowedAdminIp('127.0.0.1')).toBe(false);
  });

  it('trims whitespace around comma-separated entries', () => {
    process.env.ADMIN_IP_ALLOWLIST = ' 127.0.0.1 , 203.0.113.5 ';
    expect(isAllowedAdminIp('203.0.113.5')).toBe(true);
    expect(isAllowedAdminIp('127.0.0.1')).toBe(true);
  });

  it('matches an IPv4-mapped IPv6 client IP against a plain IPv4 allowlist entry', () => {
    // What a self-hosted next start/next dev server actually reports for IPv4
    // loopback when x-forwarded-for is otherwise absent (see normalize-ip.ts).
    process.env.ADMIN_IP_ALLOWLIST = '127.0.0.1';
    expect(isAllowedAdminIp('::ffff:127.0.0.1')).toBe(true);
  });
});
