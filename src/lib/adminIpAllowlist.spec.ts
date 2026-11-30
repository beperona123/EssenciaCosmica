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
  describe('CIDR entries', () => {
    const allow = (list: string, ip: string) => {
      process.env.ADMIN_IP_ALLOWLIST = list;
      return isAllowedAdminIp(ip);
    };

    it('allows IPv6 inside an allowlisted prefix and refuses outside it', () => {
      expect(allow('2804:1b3::/32', '2804:1b3:abcd:1:2:3:4:5')).toBe(true);
      expect(allow('2804:1b3::/32', '2804:1b3::')).toBe(true);
      expect(allow('2804:1b3::/32', '2804:1b4::1')).toBe(false);
      expect(allow('2804:1b3::/32', '2804:1b2:ffff::1')).toBe(false);
    });

    it('matches regardless of IPv6 textual form and case', () => {
      expect(allow('2804:01B3:0:0:0:0:0:0/32', '2804:1b3:0:0:0:0:0:9')).toBe(true);
      expect(allow('2804:1b3::/32', '2804:1B3:0000:0000:0000:0000:0000:0009')).toBe(true);
      expect(allow('2001:db8::/33', '2001:db8:7fff::1')).toBe(true);
      expect(allow('2001:db8::/33', '2001:db8:8000::1')).toBe(false);
    });

    it('supports IPv4 CIDR, non-octet-aligned prefixes and /32', () => {
      expect(allow('203.0.113.0/24', '203.0.113.200')).toBe(true);
      expect(allow('203.0.113.0/24', '203.0.114.1')).toBe(false);
      expect(allow('10.0.0.0/20', '10.0.15.255')).toBe(true);
      expect(allow('10.0.0.0/20', '10.0.16.0')).toBe(false);
      expect(allow('203.0.113.5/32', '203.0.113.5')).toBe(true);
      expect(allow('203.0.113.5/32', '203.0.113.6')).toBe(false);
    });

    it('treats IPv4-mapped client IPs as IPv4 against IPv4 CIDRs', () => {
      expect(allow('203.0.113.0/24', '::ffff:203.0.113.7')).toBe(true);
      expect(allow('203.0.113.0/24', '::ffff:cb00:7107')).toBe(true);
      expect(allow('203.0.113.0/24', '::ffff:cb00:7207')).toBe(false);
    });

    it('matches IPv4-compatible, bracketed and ported client IPs like the exact path', () => {
      expect(allow('203.0.113.0/24', '::203.0.113.7')).toBe(true);
      expect(allow('203.0.113.0/24', '203.0.113.7:8080')).toBe(true);
      expect(allow('2804:1b3::/32', '[2804:1b3::1]:443')).toBe(true);
      expect(allow('2804:1b3::/32', '[2804:1b4::1]:443')).toBe(false);
    });

    it('does not match across IP families', () => {
      expect(allow('203.0.113.0/24', '2804:1b3::1')).toBe(false);
      expect(allow('2804:1b3::/32', '203.0.113.7')).toBe(false);
    });

    it('mixes exact IPs and CIDR entries', () => {
      expect(allow('127.0.0.1, 2804:1b3::/32 ,203.0.113.5', '2804:1b3::9')).toBe(true);
      expect(allow('127.0.0.1, 2804:1b3::/32 ,203.0.113.5', '203.0.113.5')).toBe(true);
      expect(allow('127.0.0.1, 2804:1b3::/32 ,203.0.113.5', '8.8.8.8')).toBe(false);
    });

    it.each([
      '2804:1b3::/abc',
      '2804:1b3::/129',
      '2804:1b3::/-1',
      '10.0.0.0/33',
      '10.0.0.0/',
      '10.0.0.0/8/8',
      '10.0.0/8',
      'zzzz::/32',
      '999.0.0.0/8',
      '0.0.0.0/0',
      '::/0',
      '10.0.0.0/7',
      '2804:1b3::/15',
      '2804:1b3::/3',
      '::ffff:203.0.113.0/120',
      '/32',
    ])('ignores malformed entry %s without throwing and allows nothing', (entry) => {
      expect(() => allow(entry, '10.0.0.1')).not.toThrow();
      for (const ip of ['10.0.0.1', '2804:1b3::1', '0.0.0.0', '::', '8.8.8.8']) {
        expect(allow(entry, ip)).toBe(false);
      }
    });

    it('keeps valid entries working next to malformed ones', () => {
      expect(allow('bogus/xx, 2804:1b3::/32, 0.0.0.0/0', '2804:1b3::1')).toBe(true);
      expect(allow('bogus/xx, 2804:1b3::/32, 0.0.0.0/0', '8.8.8.8')).toBe(false);
    });

    it('does not throw on a malformed client IP', () => {
      expect(allow('2804:1b3::/32', 'not-an-ip')).toBe(false);
      expect(allow('2804:1b3::/32', '')).toBe(false);
    });
  });
});
