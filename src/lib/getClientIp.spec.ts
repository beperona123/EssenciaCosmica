import { getClientIp } from './getClientIp';

function makeRequest(headers: Record<string, string | null>) {
  return {
    headers: { get: (name: string) => headers[name] ?? null },
  } as unknown as Parameters<typeof getClientIp>[0];
}

const ORIGINAL_REMOTE_PREVIEW_MODE = process.env.REMOTE_PREVIEW_MODE;
const ORIGINAL_ORIGIN_VERIFY_SECRET = process.env.ORIGIN_VERIFY_SECRET;

afterEach(() => {
  if (ORIGINAL_REMOTE_PREVIEW_MODE === undefined) {
    delete process.env.REMOTE_PREVIEW_MODE;
  } else {
    process.env.REMOTE_PREVIEW_MODE = ORIGINAL_REMOTE_PREVIEW_MODE;
  }
  if (ORIGINAL_ORIGIN_VERIFY_SECRET === undefined) {
    delete process.env.ORIGIN_VERIFY_SECRET;
  } else {
    process.env.ORIGIN_VERIFY_SECRET = ORIGINAL_ORIGIN_VERIFY_SECRET;
  }
});

describe('getClientIp', () => {
  it('returns the x-forwarded-for header value when present', () => {
    expect(getClientIp(makeRequest({ 'x-forwarded-for': '203.0.113.5' }))).toBe('203.0.113.5');
  });

  it("falls back to '127.0.0.1' when the header is absent", () => {
    expect(getClientIp(makeRequest({}))).toBe('127.0.0.1');
  });

  it('ignores cf-connecting-ip when REMOTE_PREVIEW_MODE is unset', () => {
    delete process.env.REMOTE_PREVIEW_MODE;
    const req = makeRequest({ 'cf-connecting-ip': '198.51.100.9', 'x-forwarded-for': '203.0.113.5' });
    expect(getClientIp(req)).toBe('203.0.113.5');
  });

  it('prefers cf-connecting-ip over x-forwarded-for when REMOTE_PREVIEW_MODE=1', () => {
    process.env.REMOTE_PREVIEW_MODE = '1';
    const req = makeRequest({ 'cf-connecting-ip': '198.51.100.9', 'x-forwarded-for': '203.0.113.5' });
    expect(getClientIp(req)).toBe('198.51.100.9');
  });

  it('falls back to x-forwarded-for when REMOTE_PREVIEW_MODE=1 but cf-connecting-ip is absent', () => {
    process.env.REMOTE_PREVIEW_MODE = '1';
    const req = makeRequest({ 'x-forwarded-for': '203.0.113.5' });
    expect(getClientIp(req)).toBe('203.0.113.5');
  });

  describe('when ORIGIN_VERIFY_SECRET is set', () => {
    beforeEach(() => {
      process.env.ORIGIN_VERIFY_SECRET = 'edge-secret-123';
    });

    it('uses cf-connecting-ip when x-origin-verify matches ORIGIN_VERIFY_SECRET', () => {
      const req = makeRequest({
        'x-origin-verify': 'edge-secret-123',
        'cf-connecting-ip': '198.51.100.42',
        'x-forwarded-for': '127.0.0.1',
      });
      expect(getClientIp(req)).toBe('198.51.100.42');
    });

    it('ignores x-forwarded-for and cf-connecting-ip when x-origin-verify is missing', () => {
      const req = makeRequest({
        'cf-connecting-ip': '198.51.100.42',
        'x-forwarded-for': '127.0.0.1',
      });
      expect(getClientIp(req)).toBe('127.0.0.1');
      const req2 = makeRequest({
        'cf-connecting-ip': '198.51.100.42',
        'x-forwarded-for': '1.2.3.4',
      });
      expect(getClientIp(req2)).toBe('127.0.0.1');
    });

    it('ignores x-forwarded-for and cf-connecting-ip when x-origin-verify is wrong', () => {
      const req = makeRequest({
        'x-origin-verify': 'wrong-secret',
        'cf-connecting-ip': '198.51.100.42',
        'x-forwarded-for': '1.2.3.4',
      });
      expect(getClientIp(req)).toBe('127.0.0.1');
    });
  });
});
