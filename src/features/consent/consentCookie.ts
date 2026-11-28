export const CURRENT_POLICY_VERSION = '1.0';
export const CONSENT_COOKIE_KEY = 'essenciacosmica_consent';

function parseStoredConsent(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    // The banner writes the value URI-encoded; a reader may hand it back raw or decoded.
    return JSON.parse(decodeURIComponent(value));
  }
}

/** Whether the visitor still has to choose: no consent cookie, an older policy, or an unreadable value. */
export function needsConsentBanner(cookieValue: string | undefined): boolean {
  if (!cookieValue) return true;
  try {
    const parsed = parseStoredConsent(cookieValue);
    return (
      typeof parsed !== 'object' ||
      parsed === null ||
      (parsed as { policyVersion?: unknown }).policyVersion !== CURRENT_POLICY_VERSION
    );
  } catch {
    return true;
  }
}
