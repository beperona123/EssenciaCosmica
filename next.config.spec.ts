import nextConfig from './next.config';

describe('next.config', () => {
  it('allows the trycloudflare.com wildcard as a dev origin, so dev:remote sessions are not blocked by Next.js dev-server cross-origin protection', () => {
    expect(nextConfig.allowedDevOrigins).toContain('*.trycloudflare.com');
  });

  // abacatepay-webhook-signature-verification D7: AbacatePay appends ?webhookSecret= to every
  // delivery, so no webhook request line may be logged.
  describe('incoming-request logging', () => {
    const incoming = nextConfig.logging ? nextConfig.logging.incomingRequests : undefined;
    const ignore = typeof incoming === 'object' ? (incoming.ignore ?? []) : [];
    const isIgnored = (path: string) => ignore.some((pattern) => pattern.test(path));

    it.each([
      '/api/webhooks/payment-confirmation',
      '/api/webhooks/payment-confirmation?webhookSecret=s3cret',
      '/api/webhooks/superfrete',
    ])('does not log %s', (path) => {
      expect(isIgnored(path)).toBe(true);
    });

    it.each(['/', '/api/orders/1', '/perfil/pedidos', '/api/webhooks-docs'])('still logs %s', (path) => {
      expect(isIgnored(path)).toBe(false);
    });
  });

  it('turns off dev logging of Server Action arguments (serverFunctions: false)', () => {
    const logging = typeof nextConfig.logging === 'object' ? nextConfig.logging : undefined;
    expect(logging?.serverFunctions).toBe(false);
  });
});
