/**
 * @jest-environment node
 */
import { buildBaselineSecurityHeaders, PERMISSIONS_POLICY } from './securityHeaders';

describe('buildBaselineSecurityHeaders', () => {
  it('returns the four baseline security headers with strict values', () => {
    const headers = buildBaselineSecurityHeaders();
    const byKey = Object.fromEntries(headers.map((h) => [h.key, h.value]));

    expect(byKey['X-Content-Type-Options']).toBe('nosniff');
    expect(byKey['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
    expect(byKey['X-Frame-Options']).toBe('DENY');
    expect(byKey['Permissions-Policy']).toBe(PERMISSIONS_POLICY);
    expect(PERMISSIONS_POLICY).toContain('camera=()');
    expect(PERMISSIONS_POLICY).toContain('microphone=()');
    expect(PERMISSIONS_POLICY).toContain('geolocation=()');
  });
});
