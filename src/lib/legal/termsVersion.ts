/**
 * Version of the Terms of Use and Privacy Policy a customer accepts at sign-up,
 * stored on `User.termsVersion` by both sign-up paths (`auth-terms-and-entry-fixes`
 * D1). Bump it when `/termos` or `/privacidade` changes materially.
 */
export const CURRENT_TERMS_VERSION = '1.0';

/** The two `User` columns that record an acceptance made now. */
export function termsAcceptanceRecord(now: Date = new Date()) {
  return { termsAcceptedAt: now, termsVersion: CURRENT_TERMS_VERSION };
}
