'use client';

import React, { useCallback, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { ChevronDown } from 'lucide-react';
import { m, AnimatePresence } from 'framer-motion';
import { Button } from '@/reusable/ui/button';
import { Checkbox } from '@/reusable/ui/checkbox';
import { Typography } from '@/reusable/ui/typography';
import { isAdminPath } from '@/reusable/layout/HideOnAdminRoute';
import { saveConsentAction } from '@/actions/consent/save-consent.action';
import { safeReadCookie, safeWriteCookie } from '@/lib/safeStorage';
import {
  CONSENT_BANNER_ATTR,
  CONSENT_COOKIE_KEY,
  CONSENT_HIDDEN_ATTR,
  CURRENT_POLICY_VERSION,
  needsConsentBanner,
} from '../consentCookie';

function extractCookieValue(cookieHeader: string, key: string): string | undefined {
  const prefix = `${key}=`;
  for (const entry of cookieHeader.split(';')) {
    const trimmed = entry.trim();
    if (trimmed.startsWith(prefix)) {
      return trimmed.slice(prefix.length);
    }
  }
  return undefined;
}

function hasCurrentConsentInDocumentCookie(): boolean {
  const cookieResult = safeReadCookie();
  if (!cookieResult.ok) return false;
  const rawValue = extractCookieValue(cookieResult.value, CONSENT_COOKIE_KEY);
  return !needsConsentBanner(rawValue);
}

/**
 * Equal visual weight for both primary LGPD choices ("Apenas essenciais" and "Aceitar tudo"):
 * identical surface, border, contrast, sizing, and typography so neither option nudges the visitor.
 */
const EQUAL_CHOICE_BUTTON_CLASS =
  'flex-1 sm:flex-none rounded-full px-4 sm:px-5 min-h-10 py-2 text-[11px] sm:text-xs uppercase tracking-[0.12em] font-semibold border border-umber bg-umber text-surface hover:bg-primary hover:border-primary hover:text-on-primary transition-colors whitespace-nowrap';

/**
 * Rendered directly in the static shell (`RootLayout`) so first-time visitors paint it with FCP.
 * Returning visitors and `/admin` routes are hidden before first paint by `CONSENT_PREPAINT_SCRIPT`.
 */
export function CookieConsentBanner({ initialOpen = true }: { initialOpen?: boolean }) {
  const [dismissed, setDismissed] = useState(false);
  const [isCustomizing, setIsCustomizing] = useState(false);
  const [analyticsEnabled, setAnalyticsEnabled] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const subscribeConsent = useCallback(
    (onStoreChange: () => void) => {
      if (!initialOpen) return () => {};
      window.addEventListener('focus', onStoreChange);
      window.addEventListener('popstate', onStoreChange);
      document.addEventListener('visibilitychange', onStoreChange);
      return () => {
        window.removeEventListener('focus', onStoreChange);
        window.removeEventListener('popstate', onStoreChange);
        document.removeEventListener('visibilitychange', onStoreChange);
      };
    },
    [initialOpen],
  );
  // Read `window.location.pathname` on the client instead of `usePathname()` so the banner
  // stays inside the static shell under Next 16 `cacheComponents` (no dynamic hook bailout).
  // `/admin` initial loads are also hidden before first paint by `CONSENT_PREPAINT_SCRIPT`.
  const getClientConsentSnapshot = useCallback(
    () =>
      !initialOpen ||
      isAdminPath(window.location.pathname) ||
      hasCurrentConsentInDocumentCookie(),
    [initialOpen],
  );
  const getServerConsentSnapshot = useCallback(() => !initialOpen, [initialOpen]);
  const hasSavedConsent = useSyncExternalStore(
    subscribeConsent,
    getClientConsentSnapshot,
    getServerConsentSnapshot,
  );
  const isOpen = initialOpen && !dismissed && !hasSavedConsent;

  const handleSave = async (analytics: boolean) => {
    if (isSaving) return;
    setIsSaving(true);
    try {
      const categories = { analytics };
      const consentState = {
        policyVersion: CURRENT_POLICY_VERSION,
        categories,
        consentedAt: new Date().toISOString(),
        consentId: crypto.randomUUID(),
      };

      const d = new Date();
      d.setFullYear(d.getFullYear() + 1);
      const writeResult = safeWriteCookie(
        `${CONSENT_COOKIE_KEY}=${encodeURIComponent(JSON.stringify(consentState))}; expires=${d.toUTCString()}; path=/; SameSite=Lax`,
      );
      if (!writeResult.ok) {
        return;
      }

      document.documentElement.setAttribute(CONSENT_HIDDEN_ATTR, '1');
      await saveConsentAction(categories);
      setDismissed(true);
    } finally {
      setIsSaving(false);
    }
  };

  const bannerDataAttr = { [CONSENT_BANNER_ATTR]: '' };

  return (
    <AnimatePresence>
      {isOpen && (
        <m.div
          {...bannerDataAttr}
          initial={false}
          animate={{ y: 0 }}
          exit={{ y: '100%' }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          className="ec-cookie-banner fixed bottom-0 left-0 w-full z-[1000000000] bg-surface border-t border-outline shadow-[0_-12px_36px_rgba(0,0,0,0.14)] px-4 py-3 md:px-6 md:py-4"
          role="region"
          aria-label="Aviso de cookies"
        >
          <div className="mx-auto max-w-6xl space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex-1 space-y-1 text-left">
                <Typography as="h2" variant="h4" color="inherit" className="text-umber">
                  Nós valorizamos sua privacidade.
                </Typography>
                <Typography
                  as="p"
                  variant="body"
                  color="inherit"
                  className="text-sm lg:text-sm font-normal text-umber/85 max-w-3xl leading-relaxed"
                >
                  Usamos cookies essenciais para o funcionamento da loja e, com sua permissão, cookies de análise.{' '}
                  <Link
                    href="/privacidade"
                    className="font-semibold underline underline-offset-4 decoration-umber/40 hover:decoration-umber transition-colors"
                  >
                    Política de Privacidade e Cookies
                  </Link>
                  .
                </Typography>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 w-full lg:w-auto shrink-0">
                <div className="flex items-center gap-2.5 w-full sm:w-auto">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={isSaving}
                    onClick={() => handleSave(false)}
                    className={EQUAL_CHOICE_BUTTON_CLASS}
                  >
                    Apenas essenciais
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={isSaving}
                    onClick={() => handleSave(true)}
                    className={EQUAL_CHOICE_BUTTON_CLASS}
                  >
                    Aceitar tudo
                  </Button>
                </div>

                <Button
                  type="button"
                  variant="ghost"
                  disabled={isSaving}
                  aria-expanded={isCustomizing}
                  aria-controls="cookie-consent-preferences"
                  onClick={() => setIsCustomizing((open) => !open)}
                  className="h-10 px-3 text-xs uppercase tracking-[0.14em] font-semibold text-umber hover:text-umber hover:bg-umber/10 rounded-full"
                >
                  Personalizar
                  <ChevronDown
                    aria-hidden="true"
                    className={`size-4 transition-transform duration-200 ${isCustomizing ? 'rotate-180' : ''}`}
                  />
                </Button>
              </div>
            </div>

            {isCustomizing && (
              <div
                id="cookie-consent-preferences"
                className="border-t border-umber/15 pt-4 flex flex-col sm:flex-row sm:items-end justify-between gap-4"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1">
                  <label
                    htmlFor="essential-strip"
                    className="flex items-start gap-3 rounded-[var(--radius)] border border-umber/20 bg-umber/[0.04] px-3.5 py-2.5 cursor-not-allowed"
                  >
                    <Checkbox
                      id="essential-strip"
                      checked={true}
                      disabled
                      className="mt-0.5 data-[state=checked]:bg-umber data-[state=checked]:text-surface border-umber/40"
                    />
                    <span className="space-y-0.5">
                      <span className="block text-sm font-headline font-semibold text-umber">
                        Essenciais (sempre ativos)
                      </span>
                      <span className="block text-xs font-body text-umber/80">
                        Necessários para carrinho, login e finalização de compras.
                      </span>
                    </span>
                  </label>

                  <label
                    htmlFor="analytics-strip"
                    className="flex items-start gap-3 rounded-[var(--radius)] border border-umber/25 bg-surface px-3.5 py-2.5 cursor-pointer hover:border-umber/50 transition-colors"
                  >
                    <Checkbox
                      id="analytics-strip"
                      checked={analyticsEnabled}
                      onCheckedChange={(checked) => setAnalyticsEnabled(checked === true)}
                      className="mt-0.5 data-[state=checked]:bg-primary data-[state=checked]:text-on-primary border-umber/50"
                    />
                    <span className="space-y-0.5">
                      <span className="block text-sm font-headline font-semibold text-umber">
                        Análise (opcional)
                      </span>
                      <span className="block text-xs font-body text-umber/80">
                        Ajudam a entender como a loja é usada para melhorar sua experiência.
                      </span>
                    </span>
                  </label>
                </div>

                <Button
                  type="button"
                  variant="outline"
                  disabled={isSaving}
                  onClick={() => handleSave(analyticsEnabled)}
                  className={EQUAL_CHOICE_BUTTON_CLASS}
                >
                  Salvar preferências
                </Button>
              </div>
            )}
          </div>
        </m.div>
      )}
    </AnimatePresence>
  );
}
