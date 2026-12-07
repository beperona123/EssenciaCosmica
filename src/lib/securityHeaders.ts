export interface SecurityHeaderEntry {
  readonly key: string;
  readonly value: string;
}

/**
 * Browser features disabled across the storefront and admin (`security-headers`, SEC-A13).
 * Inventory verified: the app uses no camera, microphone, geolocation, payment-request,
 * USB, or Topics API.
 */
export const PERMISSIONS_POLICY =
  'camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()';

export function buildBaselineSecurityHeaders(): SecurityHeaderEntry[] {
  return [
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'Permissions-Policy', value: PERMISSIONS_POLICY },
  ];
}
