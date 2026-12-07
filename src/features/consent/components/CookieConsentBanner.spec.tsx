import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react';
import { saveConsentAction } from '@/actions/consent/save-consent.action';
import {
  CONSENT_BANNER_ATTR,
  CONSENT_COOKIE_KEY,
  CONSENT_HIDDEN_ATTR,
  CURRENT_POLICY_VERSION,
} from '../consentCookie';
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
    window.history.pushState({}, '', '/');
    resetCookieMock();
    document.documentElement.removeAttribute(CONSENT_HIDDEN_ATTR);
    jest.clearAllMocks();
  });

  it('renders in the static shell by default (no initialOpen prop needed) with data-cookie-consent-banner', () => {
    const { getByRole } = render(<CookieConsentBanner />);
    const banner = getByRole('region', { name: 'Aviso de cookies' });
    expect(banner.hasAttribute(CONSENT_BANNER_ATTR)).toBe(true);
  });

  it('RootLayout renders CookieConsentBanner directly in the static shell without a Suspense boundary', () => {
    const layoutSource = fs.readFileSync(path.join(process.cwd(), 'src/app/layout.tsx'), 'utf8');
    expect(layoutSource).not.toContain('CookieConsentGate');
    expect(layoutSource).toContain('CONSENT_PREPAINT_SCRIPT');
    expect(layoutSource).toContain('<CookieConsentBanner');
  });

  it('presents equal-weight "Apenas essenciais" and "Aceitar tudo" buttons with "Personalizar" collapsed by default', () => {
    const { getByRole, queryByRole } = render(<CookieConsentBanner />);
    const acceptAll = getByRole('button', { name: 'Aceitar tudo' });
    const essentialOnly = getByRole('button', { name: 'Apenas essenciais' });
    const customize = getByRole('button', { name: 'Personalizar' });

    // Equal visual weight: identical button styling classes.
    expect(acceptAll.className).toBe(essentialOnly.className);
    expect(customize.getAttribute('aria-expanded')).toBe('false');
    // Layer 2 checkboxes are hidden until the user asks to customize.
    expect(queryByRole('checkbox')).toBeNull();
  });

  it('saves analytics=true and hides immediately when clicking "Aceitar tudo"', async () => {
    const { getByRole, queryByRole } = render(<CookieConsentBanner />);
    fireEvent.click(getByRole('button', { name: 'Aceitar tudo' }));

    await waitFor(() => {
      expect(queryByRole('region', { name: 'Aviso de cookies' })).toBeNull();
    });
    expect(saveConsentAction).toHaveBeenCalledWith({ analytics: true });
    expect(document.documentElement.getAttribute(CONSENT_HIDDEN_ATTR)).toBe('1');
    expect(cookieStore).toContain(`${CONSENT_COOKIE_KEY}=`);
  });

  it('saves analytics=false and hides immediately when clicking "Apenas essenciais"', async () => {
    const { getByRole, queryByRole } = render(<CookieConsentBanner />);
    fireEvent.click(getByRole('button', { name: 'Apenas essenciais' }));

    await waitFor(() => {
      expect(queryByRole('region', { name: 'Aviso de cookies' })).toBeNull();
    });
    expect(saveConsentAction).toHaveBeenCalledWith({ analytics: false });
    expect(document.documentElement.getAttribute(CONSENT_HIDDEN_ATTR)).toBe('1');
  });

  it('reveals category toggles when clicking "Personalizar" and saves chosen preferences', async () => {
    const { getByRole, queryByRole } = render(<CookieConsentBanner />);
    const customize = getByRole('button', { name: 'Personalizar' });
    fireEvent.click(customize);
    expect(customize.getAttribute('aria-expanded')).toBe('true');

    const analyticsToggle = getByRole('checkbox', { name: /análise/i });
    expect(analyticsToggle.getAttribute('data-state')).toBe('unchecked');
    fireEvent.click(analyticsToggle);
    expect(analyticsToggle.getAttribute('data-state')).toBe('checked');

    fireEvent.click(getByRole('button', { name: 'Salvar preferências' }));
    await waitFor(() => {
      expect(queryByRole('region', { name: 'Aviso de cookies' })).toBeNull();
    });
    expect(saveConsentAction).toHaveBeenCalledWith({ analytics: true });
  });

  it('is open in the first render when the server says the visitor still has to choose', () => {
    const { queryByRole } = render(<CookieConsentBanner initialOpen />);
    expect(queryByRole('region', { name: 'Aviso de cookies' })).not.toBeNull();
  });

  it('renders nothing when the server found a current consent', () => {
    const { container } = render(<CookieConsentBanner initialOpen={false} />);
    expect(container.firstChild).toBeNull();
  });

  it('closes when initialOpen rerenders from true to false', async () => {
    const { queryByRole, rerender } = render(<CookieConsentBanner initialOpen />);
    expect(queryByRole('region', { name: 'Aviso de cookies' })).not.toBeNull();

    rerender(<CookieConsentBanner initialOpen={false} />);

    await waitFor(() => {
      expect(queryByRole('region', { name: 'Aviso de cookies' })).toBeNull();
    });
  });

  it('closes on window focus and visibilitychange after another tab saves a current consent cookie', async () => {
    const { queryByRole, unmount } = render(<CookieConsentBanner initialOpen />);
    expect(queryByRole('region', { name: 'Aviso de cookies' })).not.toBeNull();

    const outdatedConsent = encodeURIComponent(
      JSON.stringify({
        policyVersion: '0.9',
        categories: { analytics: false },
        consentedAt: '2026-11-28T00:00:00.000Z',
      }),
    );
    window.document.cookie = `other=1; ${CONSENT_COOKIE_KEY}=${outdatedConsent}`;
    fireEvent.focus(window);
    expect(queryByRole('region', { name: 'Aviso de cookies' })).not.toBeNull();

    const currentConsent = encodeURIComponent(
      JSON.stringify({
        policyVersion: CURRENT_POLICY_VERSION,
        categories: { analytics: true },
        consentedAt: '2026-11-28T00:00:00.000Z',
      }),
    );
    window.document.cookie = `other=1; ${CONSENT_COOKIE_KEY}=${currentConsent}`;
    fireEvent.focus(window);

    await waitFor(() => {
      expect(queryByRole('region', { name: 'Aviso de cookies' })).toBeNull();
    });
    unmount();

    resetCookieMock();
    const secondRender = render(<CookieConsentBanner initialOpen />);
    expect(secondRender.queryByRole('region', { name: 'Aviso de cookies' })).not.toBeNull();
    window.document.cookie = `${CONSENT_COOKIE_KEY}=${currentConsent}`;
    fireEvent(window.document, new Event('visibilitychange'));

    await waitFor(() => {
      expect(secondRender.queryByRole('region', { name: 'Aviso de cookies' })).toBeNull();
    });
  });

  it('stacks above everything, including the toasts (sonner uses z-index 999999999)', async () => {
    const { findByRole } = render(<CookieConsentBanner initialOpen />);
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

    const { findByRole } = render(<CookieConsentBanner initialOpen />);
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

    const { findByRole, getByRole, queryByRole } = render(<CookieConsentBanner initialOpen />);
    await findByRole('region', { name: 'Aviso de cookies' }, { timeout: 3000 });

    fireEvent.click(getByRole('button', { name: 'Aceitar tudo' }));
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
      window.history.pushState({}, '', adminPath);
      const { queryByRole } = render(<CookieConsentBanner initialOpen />);
      await new Promise((resolve) => setTimeout(resolve, 1200));
      expect(queryByRole('region', { name: 'Aviso de cookies' })).toBeNull();
    },
  );
});
