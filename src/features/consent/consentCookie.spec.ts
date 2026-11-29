import { CURRENT_POLICY_VERSION, needsConsentBanner } from './consentCookie';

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
