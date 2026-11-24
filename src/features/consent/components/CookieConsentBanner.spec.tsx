import React from 'react';
import { fireEvent, render } from '@testing-library/react';
import { CookieConsentBanner } from './CookieConsentBanner';

let mockPathname = '/';
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), prefetch: jest.fn() }),
  usePathname: () => mockPathname,
  useSearchParams: () => new URLSearchParams(),
}));

// Without this, the component's import chain (saveConsentAction ->
// consent.service -> @/prisma/db) reaches the real Prisma Next runtime,
// which is an ESM-only module Jest's CJS loader can't require directly —
// see src/lib/test-infra/no-unmocked-real-clients.spec.ts's rule for why
// unit specs must never transitively reach a real Prisma/Redis client.
jest.mock('@/actions/consent/save-consent.action', () => ({
  saveConsentAction: jest.fn(),
}));

// Mock cookies for test environment
let cookieStore = '';
const resetCookieMock = () => {
  cookieStore = '';
  Object.defineProperty(window.document, 'cookie', {
    configurable: true,
    get: () => cookieStore,
    set: (value: string) => {
      cookieStore = value;
    },
  });
};
resetCookieMock();

describe('CookieConsentBanner', () => {
  beforeEach(() => {
    mockPathname = '/';
    resetCookieMock();
    jest.clearAllMocks();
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

  it('treats an unreadable document.cookie as no consent yet and opens the banner without crashing', async () => {
    Object.defineProperty(window.document, 'cookie', {
      configurable: true,
      get: () => {
        throw new DOMException('Access is denied for this document.', 'SecurityError');
      },
      set: () => {},
    });

    const { findByRole } = render(<CookieConsentBanner />);
    const banner = await findByRole('region', { name: 'Aviso de cookies' }, { timeout: 3000 });
    expect(banner).toBeTruthy();
  });

  it('keeps the banner open without an unhandled rejection when writing document.cookie throws', async () => {
    Object.defineProperty(window.document, 'cookie', {
      configurable: true,
      get: () => '',
      set: () => {
        throw new DOMException('Access is denied for this document.', 'SecurityError');
      },
    });

    const unhandledRejection = jest.fn();
    process.on('unhandledRejection', unhandledRejection);

    const { findByRole, getByRole, queryByRole } = render(<CookieConsentBanner />);
    await findByRole('region', { name: 'Aviso de cookies' }, { timeout: 3000 });

    fireEvent.click(getByRole('button', { name: 'Aceitar Todos' }));
    await new Promise((resolve) => setTimeout(resolve, 50));

    process.off('unhandledRejection', unhandledRejection);

    expect(unhandledRejection).not.toHaveBeenCalled();
    expect(queryByRole('region', { name: 'Aviso de cookies' })).not.toBeNull();
  });

  // admin-mobile-shell-and-lists Task 1.2: never render storefront cookie banner under /admin.
  it.each(['/admin', '/admin/login', '/admin/orders'])(
    'does not render under %s even when no consent cookie is present',
    async (adminPath) => {
      mockPathname = adminPath;
      const { queryByRole } = render(<CookieConsentBanner />);
      await new Promise((resolve) => setTimeout(resolve, 1200));
      expect(queryByRole('region', { name: 'Aviso de cookies' })).toBeNull();
    },
  );
});
