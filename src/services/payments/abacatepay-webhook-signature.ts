import crypto from 'crypto';

/**
 * Chave pública fixa documentada pela AbacatePay (https://docs.abacatepay.com/pages/webhooks/security).
 * A assinatura HMAC prova apenas integridade do payload, não autenticidade de origem:
 * a origem é validada por `X-Webhook-Secret` e o pagamento é confirmado na API da AbacatePay.
 */
export const ABACATEPAY_PUBLIC_KEY =
  't9dXRhHHo3yDEj5pVDYz0frf7q6bMKyMRmxxCPIPp3RCplBfXRxqlC6ZpiWmOqj4L63qEaeUOtrCI8P0VMUgo6iIga2ri9ogaHFs0WIIywSMg0q7RmBfybe1E5XJcfC4IW3alNqym0tXoAKkzvfEjZxV6bE0oG2zJrNNYmUCKZyV0KZ3JS8Votf9EAWWYdiDkMkpbMdPggfh1EqHlVkMiTady6jOR3hyzGEHrIz2Ret0xHKMbiqkr9HS1JhNHDX9';

export function abacatePaySignature(rawBody: string): string {
  return crypto.createHmac('sha256', ABACATEPAY_PUBLIC_KEY).update(Buffer.from(rawBody, 'utf8')).digest('base64');
}

// Comparação em tempo constante contra o corpo bruto recebido
export function isValidAbacatePaySignature(rawBody: string, signature: string | null): boolean {
  if (!signature) return false;
  const expected = Buffer.from(abacatePaySignature(rawBody));
  const provided = Buffer.from(signature);
  return expected.length === provided.length && crypto.timingSafeEqual(expected, provided);
}
