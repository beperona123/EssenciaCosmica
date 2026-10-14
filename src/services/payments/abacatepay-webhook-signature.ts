import crypto from 'crypto';

/**
 * The key AbacatePay signs every webhook body with, copied verbatim from its docs
 * (https://docs.abacatepay.com/pages/webhooks/security). It is public, the same
 * for every account, so it is a constant, not an env var.
 *
 * Because anyone can compute this HMAC, a valid signature proves only that the
 * body is a well-formed, unaltered AbacatePay delivery. It is not proof of
 * origin. The `X-Webhook-Secret` header authenticates the sender, and the
 * payment itself is confirmed with AbacatePay's API
 * (`abacatepay-webhook-signature-verification` D2, D5).
 */
export const ABACATEPAY_PUBLIC_KEY =
  't9dXRhHHo3yDEj5pVDYz0frf7q6bMKyMRmxxCPIPp3RCplBfXRxqlC6ZpiWmOqj4L63qEaeUOtrCI8P0VMUgo6iIga2ri9ogaHFs0WIIywSMg0q7RmBfybe1E5XJcfC4IW3alNqym0tXoAKkzvfEjZxV6bE0oG2zJrNNYmUCKZyV0KZ3JS8Votf9EAWWYdiDkMkpbMdPggfh1EqHlVkMiTady6jOR3hyzGEHrIz2Ret0xHKMbiqkr9HS1JhNHDX9';

/** Base64 HMAC-SHA256 of the exact raw body under the published key, as AbacatePay computes it. */
export function abacatePaySignature(rawBody: string): string {
  return crypto.createHmac('sha256', ABACATEPAY_PUBLIC_KEY).update(Buffer.from(rawBody, 'utf8')).digest('base64');
}

/** Constant-time check of an `X-Webhook-Signature` header against the raw body. */
export function isValidAbacatePaySignature(rawBody: string, signature: string | null): boolean {
  if (!signature) return false;
  const expected = Buffer.from(abacatePaySignature(rawBody));
  const provided = Buffer.from(signature);
  return expected.length === provided.length && crypto.timingSafeEqual(expected, provided);
}
