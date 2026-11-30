'use client';
import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import axios from 'axios';
import '@/lib/httpClient';
import { apiErrorMessage, hasErrorResponse } from '@/lib/httpError';
import { Typography } from '@/reusable/ui/typography';
import { Input } from '@/reusable/ui/input';
import { Button } from '@/reusable/ui/button';
import { RoughCard } from '@/reusable/ui/RoughCard';
import { appToast } from '@/lib/toast';

const SLOW_REQUEST_NOTICE_MS = 5000;

// Only ever navigates within this app: rejects an absolute or protocol-relative
// `returnTo` (e.g. "https://evil.com" or "//evil.com") to avoid an open redirect.
function safeReturnTo(raw: string | null): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//')) return '/';
  return raw;
}

export default function RemotePreviewPage() {
  // useSearchParams() bails out of static prerendering unless wrapped in Suspense —
  // unlike the admin/(dashboard) routes (always dynamically rendered behind auth),
  // this is a plain public route Next.js tries to prerender at build time.
  return (
    <Suspense>
      <RemotePreviewForm />
    </Suspense>
  );
}

function RemotePreviewForm() {
  const searchParams = useSearchParams();
  const returnTo = safeReturnTo(searchParams.get('returnTo'));

  const [passcode, setPasscode] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);

    let slowNoticeId: string | number | undefined;
    const slowTimer = setTimeout(() => {
      slowNoticeId = appToast.info('Ainda verificando...', {
        description: 'A primeira requisição pode demorar um pouco enquanto o servidor compila a rota.',
      });
    }, SLOW_REQUEST_NOTICE_MS);

    try {
      await axios.post('/api/remote-preview/unlock', { passcode });
      clearTimeout(slowTimer);
      if (slowNoticeId !== undefined) appToast.dismiss(slowNoticeId);
      // Full page navigation, not router.push(): the root layout's Footer (with its logo
      // image) renders on this page too, so that image is correctly
      // gated pre-auth and fails to load — a client-side route change wouldn't retry
      // that already-failed <img>, leaving it visibly broken even once authenticated.
      window.location.href = returnTo;
    } catch (err: unknown) {
      clearTimeout(slowTimer);
      if (slowNoticeId !== undefined) appToast.dismiss(slowNoticeId);
      const msg = hasErrorResponse(err)
        ? apiErrorMessage(err, 'Senha incorreta.')
        : 'Ocorreu um erro ao verificar a senha.';
      appToast.error(msg);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-surface p-4">
      <RoughCard className="w-full max-w-md p-8">
        <div className="text-center mb-8">
          <Typography variant="h1" color="light-bg" className="mb-2">Acesso remoto</Typography>
          <Typography variant="body" color="light-bg" className="opacity-70">
            Digite a senha de pré-visualização para continuar.
          </Typography>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <Typography asChild variant="body" color="light-bg" className="block text-sm font-medium mb-1">
              <label htmlFor="remote-preview-passcode">Senha</label>
            </Typography>
            <Input
              id="remote-preview-passcode"
              variant="onLightBG"
              type="password"
              required
              autoFocus
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              aria-required="true"
            />
          </div>

          <Button
            id="remote-preview-submit"
            type="submit"
            className="w-full mt-4"
            disabled={isLoading}
            isLoading={isLoading}
          >
            Entrar
          </Button>
        </form>
      </RoughCard>
    </div>
  );
}
