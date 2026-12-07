import {
  CONSENT_BANNER_ATTR,
  CONSENT_COOKIE_KEY,
  CONSENT_HIDDEN_ATTR,
  CONSENT_PREPAINT_SCRIPT,
  CURRENT_POLICY_VERSION,
  needsConsentBanner,
} from './consentCookie';

const stored = (policyVersion: string) =>
  JSON.stringify({ policyVersion, categories: { analytics: false }, consentedAt: '2026-11-28T00:00:00Z' });

describe('needsConsentBanner', () => {
  it('opens the banner when there is no consent cookie', () => {
    expect(needsConsentBanner(undefined)).toBe(true);
  });

  it('keeps it closed for a consent on the current policy version, raw or URI-encoded', () => {
    expect(needsConsentBanner(stored(CURRENT_POLICY_VERSION))).toBe(false);
    expect(needsConsentBanner(encodeURIComponent(stored(CURRENT_POLICY_VERSION)))).toBe(false);
  });

  it('reopens it for another policy version or an unreadable value', () => {
    expect(needsConsentBanner(stored('0.9'))).toBe(true);
    expect(needsConsentBanner('not-json')).toBe(true);
  });
});

describe('CONSENT_PREPAINT_SCRIPT', () => {
  function runPrepaintScript(cookie: string | Error, pathname = '/'): string | null {
    const attrs = new Map<string, string>();
    const fakeDocument = {
      get cookie(): string {
        if (cookie instanceof Error) throw cookie;
        return cookie;
      },
      documentElement: {
        setAttribute: (k: string, v: string) => attrs.set(k, v),
      },
    };
    const fn = new Function('document', 'location', CONSENT_PREPAINT_SCRIPT);
    fn(fakeDocument, { pathname });
    return attrs.get(CONSENT_HIDDEN_ATTR) ?? null;
  }

  it('exports the banner and hidden data attributes', () => {
    expect(CONSENT_BANNER_ATTR).toBe('data-cookie-consent-banner');
    expect(CONSENT_HIDDEN_ATTR).toBe('data-consent-hidden');
  });

  it('leaves the banner visible on first visit (no consent cookie)', () => {
    expect(runPrepaintScript('')).toBeNull();
  });

  it('hides the banner before paint when a current consent cookie exists (raw or URI-encoded)', () => {
    expect(runPrepaintScript(`${CONSENT_COOKIE_KEY}=${stored(CURRENT_POLICY_VERSION)}`)).toBe('1');
    expect(
      runPrepaintScript(`other=1; ${CONSENT_COOKIE_KEY}=${encodeURIComponent(stored(CURRENT_POLICY_VERSION))}`),
    ).toBe('1');
  });

  it('leaves the banner visible for an outdated or unreadable cookie, or when document.cookie throws', () => {
    expect(runPrepaintScript(`${CONSENT_COOKIE_KEY}=${encodeURIComponent(stored('0.9'))}`)).toBeNull();
    expect(runPrepaintScript(`${CONSENT_COOKIE_KEY}=not-json`)).toBeNull();
    expect(runPrepaintScript(new Error('SecurityError'))).toBeNull();
  });

  it('hides the banner before paint on /admin routes even with no cookie', () => {
    expect(runPrepaintScript('', '/admin')).toBe('1');
    expect(runPrepaintScript('', '/admin/orders')).toBe('1');
  });
});
