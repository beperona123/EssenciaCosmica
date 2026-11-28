'use client';

import React, { useCallback, useState, useSyncExternalStore } from 'react';
import { Button } from '@/reusable/ui/button';
import { Checkbox } from '@/reusable/ui/checkbox';
import { saveConsentAction } from '@/actions/consent/save-consent.action';
import { safeReadCookie, safeWriteCookie } from '@/lib/safeStorage';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { isAdminPath } from '@/reusable/layout/HideOnAdminRoute';
import { m, AnimatePresence } from 'framer-motion';
import { CONSENT_COOKIE_KEY, CURRENT_POLICY_VERSION, needsConsentBanner } from '../consentCookie';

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

/** `initialOpen` comes from the server (`CookieConsentGate`), so the banner is in the first paint. */
export function CookieConsentBanner({ initialOpen }: { initialOpen: boolean }) {
  const pathname = usePathname();
  const [dismissed, setDismissed] = useState(false);
  const [analyticsEnabled, setAnalyticsEnabled] = useState(false);

  const subscribeConsent = useCallback(
    (onStoreChange: () => void) => {
      if (!initialOpen) return () => {};
      window.addEventListener('focus', onStoreChange);
      document.addEventListener('visibilitychange', onStoreChange);
      return () => {
        window.removeEventListener('focus', onStoreChange);
        document.removeEventListener('visibilitychange', onStoreChange);
      };
    },
    [initialOpen],
  );
  const getClientConsentSnapshot = useCallback(
    () => (initialOpen ? hasCurrentConsentInDocumentCookie() : true),
    [initialOpen],
  );
  const getServerConsentSnapshot = useCallback(() => !initialOpen, [initialOpen]);
  const hasSavedConsent = useSyncExternalStore(
    subscribeConsent,
    getClientConsentSnapshot,
    getServerConsentSnapshot,
  );
  const isOpen = initialOpen && !dismissed && !hasSavedConsent;

  const handleSave = async (acceptAll: boolean) => {
    const categories = {
      analytics: acceptAll ? true : analyticsEnabled,
    };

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

    await saveConsentAction(categories);
    setDismissed(true);
  };

  // The admin is not the storefront: no cookie banner over its pages or login.
  if (isAdminPath(pathname)) return null;

  return (
    <AnimatePresence>
      {isOpen && (
        <m.div
          initial={false}
          animate={{ y: 0 }}
          exit={{ y: "100%" }}
          transition={{ type: "spring", stiffness: 200, damping: 25 }}
          className="fixed bottom-0 left-0 w-full z-[1000000000] bg-surface border-t border-outline shadow-[0_-10px_40px_rgba(0,0,0,0.15)] p-4 md:p-6 flex flex-col xl:flex-row items-center justify-between gap-6"
          role="region"
          aria-label="Aviso de cookies"
        >
          <div aria-hidden="true" className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-primary/50 via-primary to-primary/50" />
          
          <div className="flex-1 space-y-1 text-center xl:text-left">
            <h3 className="text-xl font-headline font-semibold text-umber">
              Nós valorizamos sua privacidade.
            </h3>
            <p className="text-sm font-body text-umber font-medium max-w-4xl opacity-90 mx-auto xl:mx-0">
              Utilizamos cookies essenciais (obrigatórios) para o funcionamento da plataforma e cookies de análise (opcionais) para melhorar sua experiência. Para entender detalhadamente onde e como usamos seus dados, leia nossa <Link href="/privacidade" className="font-bold underline decoration-umber/30 hover:decoration-umber transition-colors">Política de Privacidade e Cookies</Link>.
            </p>
          </div>
          
          <div className="flex flex-col sm:flex-row items-center gap-4 sm:gap-6 w-full xl:w-auto">
            <label htmlFor="essential-strip" className="flex items-center gap-2 opacity-70 cursor-not-allowed">
              <Checkbox
                id="essential-strip"
                checked={true}
                disabled
                className="data-[state=checked]:bg-primary data-[state=checked]:text-on-primary border-outline"
              />
              <span className="text-sm font-headline font-semibold text-umber">
                Essenciais (Obrigatório)
              </span>
            </label>

            <label htmlFor="analytics-strip" className="flex items-center gap-2 cursor-pointer hover:opacity-80 transition-opacity">
              <Checkbox 
                id="analytics-strip" 
                checked={analyticsEnabled} 
                onCheckedChange={(c) => setAnalyticsEnabled(c as boolean)} 
                className="data-[state=checked]:bg-primary data-[state=checked]:text-on-primary border-outline"
              />
              <span className="text-sm font-headline font-semibold text-umber">
                Permitir Análise
              </span>
            </label>
            
            <div className="flex w-full sm:w-auto gap-3">
              <Button 
                variant="outline" 
                onClick={() => handleSave(false)}
                className="flex-1 sm:flex-none rounded-full px-6 h-11 text-xs uppercase tracking-widest font-bold border-outline text-umber hover:bg-umber hover:text-surface transition-all"
              >
                Salvar
              </Button>
              <Button 
                onClick={() => handleSave(true)}
                className="flex-1 sm:flex-none rounded-full px-6 h-11 text-xs uppercase tracking-widest font-bold bg-primary text-on-primary hover:opacity-90 transition-all shadow-[0_0_15px_rgba(var(--primary),0.2)]"
              >
                Aceitar Todos
              </Button>
            </div>
          </div>
        </m.div>
      )}
    </AnimatePresence>
  );
}
