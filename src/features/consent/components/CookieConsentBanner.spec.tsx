import React from 'react';
import { render } from '@testing-library/react';
import { CookieConsentBanner } from './CookieConsentBanner';

// Without this, the component's import chain (saveConsentAction ->
// consent.service -> @/prisma/db) reaches the real Prisma Next runtime,
// which is an ESM-only module Jest's CJS loader can't require directly —
// see src/lib/test-infra/no-unmocked-real-clients.spec.ts's rule for why
// unit specs must never transitively reach a real Prisma/Redis client.
jest.mock('@/actions/consent/save-consent.action', () => ({
  saveConsentAction: jest.fn(),
}));

// Mock cookies for test environment
Object.defineProperty(window.document, 'cookie', {
  writable: true,
  value: '',
});

describe('CookieConsentBanner', () => {
  beforeEach(() => {
    window.document.cookie = '';
  });

  it('should not render initially to avoid hydration mismatch', () => {
    const { container } = render(<CookieConsentBanner />);
    expect(container.firstChild).toBeNull();
  });

  it('stacks above everything, including the toasts (sonner uses z-index 999999999)', async () => {
    const { findByRole } = render(<CookieConsentBanner />);
    // The banner opens one second after mount when no consent cookie exists yet.
    const banner = await findByRole('region', { name: 'Aviso de cookies' }, { timeout: 3000 });
    const z = Number(/\bz-\[(\d+)\]/.exec(banner.className)?.[1]);
    expect(z).toBeGreaterThan(999999999);
  });

  // We would typically use something like testing-library's waitFor or act
  // since the banner mounts after useEffect.
});
