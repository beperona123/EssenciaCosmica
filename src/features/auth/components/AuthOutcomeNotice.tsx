"use client";

import React, { Suspense } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { FeedbackModal } from '@/reusable/ui/FeedbackModal';

type Notice = { type: 'error' | 'info'; title: string; message: string };

const GOOGLE_FAILED: Notice = {
  type: 'error',
  title: 'Não foi possível entrar com o Google',
  message: 'Tente novamente em alguns instantes. Se continuar, entre com e-mail e senha.',
};

/**
 * pt-BR copy for each failed or cancelled Google round trip, keyed by the code
 * the callback puts on the landing URL as `error=` — `google-sign-in-feedback` D3.
 */
export const AUTH_OUTCOME_COPY: Record<string, Notice> = {
  OAUTH_CONFLICT: {
    type: 'error',
    title: 'Este e-mail já tem uma conta com senha',
    message: 'Entre com seu e-mail e senha abaixo.',
  },
  GOOGLE_CANCELLED: {
    type: 'info',
    title: 'Login com o Google cancelado',
    message: 'Nenhuma conta foi criada ou alterada. Você pode tentar de novo quando quiser.',
  },
  GOOGLE_STATE_MISMATCH: {
    type: 'error',
    title: 'Não foi possível confirmar o login com o Google',
    message: 'O login demorou demais ou foi aberto em outra aba. Tente novamente.',
  },
  GOOGLE_AUTH_FAILED: GOOGLE_FAILED,
  GOOGLE_USER_FETCH_FAILED: GOOGLE_FAILED,
  NO_CODE: GOOGLE_FAILED,
  INTERNAL_ERROR: GOOGLE_FAILED,
};

const OUTCOME_PARAMS = ['error'] as const;

function OutcomeNotice() {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const param = OUTCOME_PARAMS.find((paramName) => {
    const code = searchParams.get(paramName);
    return code !== null && Object.hasOwn(AUTH_OUTCOME_COPY, code);
  });
  const code = param ? searchParams.get(param)! : null;

  // Captured once, so the notice stays open after the code is stripped from the URL.
  const [notice, setNotice] = React.useState<Notice | null>(code ? AUTH_OUTCOME_COPY[code] : null);

  // Strip the code so a reload doesn't repeat the notice. The native History
  // API, not router.replace: the App Router syncs useSearchParams with it, and
  // a router.replace to the same path during hydration is dropped.
  React.useEffect(() => {
    if (!param) return;
    const rest = new URLSearchParams(searchParams.toString());
    rest.delete(param);
    const query = rest.toString();
    window.history.replaceState(window.history.state, '', query ? `${pathname}?${query}` : pathname);
  }, [param, pathname, searchParams]);

  if (!notice) return null;
  return (
    <FeedbackModal
      isOpen
      type={notice.type}
      title={notice.title}
      message={notice.message}
      onClose={() => setNotice(null)}
      onConfirm={() => setNotice(null)}
    />
  );
}

/** Shows the outcome of a Google round trip once, on the page it lands on. */
export function AuthOutcomeNotice() {
  // `useSearchParams` needs a Suspense boundary on statically rendered pages.
  return (
    <Suspense fallback={null}>
      <OutcomeNotice />
    </Suspense>
  );
}
