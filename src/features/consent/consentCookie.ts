export const CURRENT_POLICY_VERSION = '1.0';
export const CONSENT_COOKIE_KEY = 'essenciacosmica_consent';
export const CONSENT_BANNER_ATTR = 'data-cookie-consent-banner';
export const CONSENT_HIDDEN_ATTR = 'data-consent-hidden';

/**
 * Tiny synchronous pre-paint check injected in `<head>` so the consent banner lives in the
 * static shell (LCP = FCP on first visit) while returning visitors and `/admin` routes never
 * see a flash before hydration. Built from the constants above so it cannot drift.
 */
export const CONSENT_PREPAINT_SCRIPT = `(function(){try{if(location.pathname.indexOf('/admin')===0){document.documentElement.setAttribute('${CONSENT_HIDDEN_ATTR}','1');return;}var m=document.cookie.match(/(?:^|; )${CONSENT_COOKIE_KEY}=([^;]*)/);if(!m)return;var v=m[1],p;try{p=JSON.parse(v);}catch(e){p=JSON.parse(decodeURIComponent(v));}if(p&&typeof p==='object'&&p.policyVersion==='${CURRENT_POLICY_VERSION}'){document.documentElement.setAttribute('${CONSENT_HIDDEN_ATTR}','1');}}catch(e){}})();`;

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
