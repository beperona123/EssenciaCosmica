export function apiErrorMessage(err: unknown, fallback: string): string {
  const response = (err as { response?: { data?: { error?: string } } } | undefined)?.response;
  return response?.data?.error ?? fallback;
}

// Código estável emitido pelo apiHandler usado pelas telas para ramificar em vez de inspecionar texto
export function apiErrorCode(err: unknown): string | undefined {
  const code = (err as { response?: { data?: { code?: unknown } } } | undefined)?.response?.data?.code;
  return typeof code === 'string' ? code : undefined;
}

export function hasErrorResponse(err: unknown): boolean {
  return (err as { response?: unknown } | undefined)?.response !== undefined;
}

export function errorStatus(err: unknown): number | undefined {
  return (err as { response?: { status?: number } } | undefined)?.response?.status;
}
