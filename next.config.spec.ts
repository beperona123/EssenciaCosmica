import nextConfig from './next.config';

describe('next.config', () => {
  it('allows the trycloudflare.com wildcard as a dev origin, so dev:remote sessions are not blocked by Next.js dev-server cross-origin protection', () => {
    expect(nextConfig.allowedDevOrigins).toContain('*.trycloudflare.com');
  });
});
