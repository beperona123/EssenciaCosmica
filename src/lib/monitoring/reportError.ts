import * as Sentry from '@sentry/nextjs';
import { toClientError } from '../errors';

export type ReportContext = {
  surface: 'api' | 'action' | 'render' | 'service';
  where: string;
};

// Digests internos de controle de fluxo do Next.js que não representam falhas
const CONTROL_FLOW_DIGESTS = [
  'NEXT_REDIRECT',
  'NEXT_NOT_FOUND',
  'NEXT_HTTP_ERROR_FALLBACK',
  'NEXT_PRERENDER_INTERRUPTED',
  'NEXT_STATIC_GEN_BAILOUT',
  'DYNAMIC_SERVER_USAGE',
  'BAILOUT_TO_CLIENT_SIDE_RENDERING',
  'HANGING_PROMISE_REJECTION',
];

const MAX_CAUSE_DEPTH = 16;

function isControlFlow(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('digest' in error)) return false;
  const { digest } = error;
  return typeof digest === 'string' && CONTROL_FLOW_DIGESTS.some((prefix) => digest.startsWith(prefix));
}

export function isReportable(error: unknown): boolean {
  if (isControlFlow(error)) return false;
  return toClientError(error).isServerSide;
}

const reported = new WeakSet<object>();

function chainOf(error: object): object[] {
  const chain: object[] = [];
  let current: unknown = error;
  while (typeof current === 'object' && current !== null && !chain.includes(current) && chain.length < MAX_CAUSE_DEPTH) {
    chain.push(current);
    current = current instanceof Error ? current.cause : undefined;
  }
  return chain;
}

// Reporta o erro uma única vez (fire-and-forget), deduplicando por referência e pela cadeia de cause entre camadas
export function reportError(error: unknown, context: ReportContext): void {
  try {
    if (!isReportable(error)) return;
    const chain = typeof error === 'object' && error !== null ? chainOf(error) : [];
    if (chain.some((link) => reported.has(link))) return;
    if (Sentry.getClient() === undefined) return;

    for (const link of chain) reported.add(link);
    Sentry.captureException(error, { tags: { surface: context.surface }, extra: { where: context.where } });
  } catch {
    // Falha no reporting não pode alterar o retorno do chamador
  }
}
