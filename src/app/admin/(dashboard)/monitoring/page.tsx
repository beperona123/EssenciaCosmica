'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import '@/lib/httpClient';
import { Activity, Globe, ServerCrash } from 'lucide-react';
import { AdminPageHeader } from '@/features/admin/components/AdminPageHeader';
import { Card } from '@/reusable/ui/card';
import { Button } from '@/reusable/ui/button';
import { Typography } from '@/reusable/ui/typography';
import { appToast } from '@/lib/toast';
import { apiErrorMessage } from '@/lib/httpError';
import {
  BROWSER_CHECK_REQUEST_EVENT,
  BROWSER_CHECK_RESULT_EVENT,
  isBrowserCheckResult,
  type BrowserCheckRequestDetail,
  type BrowserCheckResultDetail,
} from '@/lib/browserCheck';

/** How long the page waits for instrumentation-client before treating the SDK as inactive. */
const BROWSER_CHECK_TIMEOUT_MS = 2000;

interface VerificationResult {
  target: 'servidor' | 'navegador';
  reported: boolean;
  eventId: string | null;
  checkedAt: string;
}

export default function AdminMonitoringPage() {
  const [isTestingServer, setIsTestingServer] = useState(false);
  const [isTestingBrowser, setIsTestingBrowser] = useState(false);
  const [lastResult, setLastResult] = useState<VerificationResult | null>(null);

  const handleServerTest = async () => {
    if (isTestingServer) return;
    setIsTestingServer(true);
    try {
      const res = await axios.get('/api/admin/monitoring/sentry-check?kind=exception');
      const payload = res.data?.data as {
        reported?: boolean;
        eventId?: string | null;
      };
      const reported = Boolean(payload?.reported);
      const eventId = payload?.eventId ?? null;
      setLastResult({
        target: 'servidor',
        reported,
        eventId,
        checkedAt: new Date().toLocaleTimeString('pt-BR'),
      });
      if (reported) {
        appToast.success('Erro de verificação enviado pelo servidor (tag check:true).');
      } else {
        appToast.success('Verificação do servidor concluída (Sentry inativo neste ambiente).');
      }
    } catch (err: unknown) {
      appToast.error(apiErrorMessage(err, 'Erro ao executar verificação no servidor.'));
    } finally {
      setIsTestingServer(false);
    }
  };

  const cancelPendingBrowserCheck = useRef<(() => void) | null>(null);

  useEffect(() => () => cancelPendingBrowserCheck.current?.(), []);

  const finishBrowserTest = useCallback((result: BrowserCheckResultDetail) => {
    if (result.failed) {
      appToast.error('Falha ao executar verificação no navegador.');
    } else {
      setLastResult({
        target: 'navegador',
        reported: result.reported,
        eventId: result.eventId,
        checkedAt: new Date().toLocaleTimeString('pt-BR'),
      });
      if (result.reported) {
        appToast.success('Erro de verificação enviado pelo navegador (tag check:true).');
      } else {
        appToast.success('Verificação do navegador executada (Sentry inativo neste ambiente).');
      }
    }
    setIsTestingBrowser(false);
  }, []);

  const handleBrowserTest = () => {
    if (isTestingBrowser || cancelPendingBrowserCheck.current) return;
    setIsTestingBrowser(true);
    const requestId = crypto.randomUUID();

    const settle = (result: BrowserCheckResultDetail) => {
      cancelPendingBrowserCheck.current?.();
      finishBrowserTest(result);
    };
    const onResult = (event: Event) => {
      const detail = (event as CustomEvent<unknown>).detail;
      if (isBrowserCheckResult(detail) && detail.requestId === requestId) settle(detail);
    };
    const timer = setTimeout(
      () => settle({ requestId, reported: false, eventId: null, failed: false }),
      BROWSER_CHECK_TIMEOUT_MS,
    );
    cancelPendingBrowserCheck.current = () => {
      clearTimeout(timer);
      window.removeEventListener(BROWSER_CHECK_RESULT_EVENT, onResult);
      cancelPendingBrowserCheck.current = null;
    };

    window.addEventListener(BROWSER_CHECK_RESULT_EVENT, onResult);
    window.dispatchEvent(
      new CustomEvent<BrowserCheckRequestDetail>(BROWSER_CHECK_REQUEST_EVENT, { detail: { requestId } }),
    );
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader title="Monitoramento" />

      <Card className="border-umber bg-surface p-6 space-y-4">
        <div className="flex items-start gap-3">
          <div className="rounded-md border border-umber bg-surface-container/20 p-2.5">
            <Activity className="w-5 h-5 text-umber" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <Typography as="h2" variant="h3" color="light-bg" className="text-umber">
              Verificação do Sentry e Source Maps
            </Typography>
            <Typography as="p" variant="body" color="light-bg" className="text-sm text-umber/80">
              Dispare eventos controlados marcados com a tag check:true para validar o envio de erros,
              remoção de dados pessoais e resolução de source maps em staging ou produção sem disparar
              alertas por e-mail.
            </Typography>
          </div>
        </div>

        <div className="flex flex-wrap gap-3 pt-2">
          <Button
            type="button"
            variant="default"
            onClick={handleServerTest}
            disabled={isTestingServer}
          >
            <ServerCrash className="w-4 h-4 mr-2" aria-hidden="true" />
            <Typography
              as="span"
              variant="label"
              color="light-bg"
              className="text-[color:var(--color-text-on-image-dark)] normal-case tracking-normal"
            >
              {isTestingServer ? 'Testando servidor...' : 'Testar erro no servidor'}
            </Typography>
          </Button>

          <Button
            type="button"
            variant="outline"
            className="border-umber"
            onClick={handleBrowserTest}
            disabled={isTestingBrowser}
          >
            <Globe className="w-4 h-4 mr-2 text-umber" aria-hidden="true" />
            <Typography as="span" variant="label" color="light-bg" className="text-umber normal-case tracking-normal">
              {isTestingBrowser ? 'Testando navegador...' : 'Testar erro no navegador'}
            </Typography>
          </Button>
        </div>

        {lastResult && (
          <div
            role="status"
            className="rounded-md border border-outline bg-surface-container/20 p-4 space-y-1"
          >
            <Typography as="p" variant="label" color="light-bg" className="text-umber normal-case tracking-normal">
              Última verificação ({lastResult.target}) às {lastResult.checkedAt}:{' '}
              {lastResult.reported ? 'enviada ao Sentry' : 'executada com SDK inativo'}
              {lastResult.eventId ? ` · ID ${lastResult.eventId}` : ''}
            </Typography>
          </div>
        )}
      </Card>
    </div>
  );
}
