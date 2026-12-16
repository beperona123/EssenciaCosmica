import { reportError } from './reportError';

// Lê apenas routeType e routePath para nunca encaminhar query, headers, cookies ou digest com dados do usuário
type RequestErrorContext = Readonly<{ routeType: string; routePath: string }>;

const MAX_PATTERN_LENGTH = 200;

function patternOf(routePath: unknown): string {
  if (typeof routePath !== 'string') return 'unknown';
  return routePath.split(/[?#]/)[0].slice(0, MAX_PATTERN_LENGTH);
}

export function reportRequestError(error: unknown, _request: unknown, context: RequestErrorContext): void {
  try {
    const routeType = typeof context?.routeType === 'string' ? context.routeType.slice(0, 20) : 'unknown';
    reportError(error, { surface: 'render', where: `${routeType} ${patternOf(context?.routePath)}` });
  } catch {
    // Falha no reporting não pode interferir no tratamento de erro do Next
  }
}
