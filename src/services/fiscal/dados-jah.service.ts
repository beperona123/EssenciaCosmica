import crypto from 'crypto';
import { ExternalServiceError, InfrastructureError } from '@/lib/errors';

const DEFAULT_BASE_URL = 'https://api-notas-api.jdmo92.easypanel.host/v1';
const TOKEN_SAFETY_MARGIN_MS = 60_000;

/**
 * `tpDanfe` is a required query param on `emit`/`consult` per design.md D1 —
 * it selects the DANFE layout Dados Jah renders (portrait/landscape/simplified
 * are the usual SEFAZ-ecosystem values). The Postman collection excerpt this
 * design was built from didn't enumerate the valid values, so `'1'` (the
 * conventional "normal/retrato" default across SEFAZ-backed providers) is a
 * placeholder — confirm against a real Dados Jah sandbox response before
 * relying on this in production, same as the other open questions in
 * DEVENVIRONMENT.md.
 */
const DEFAULT_TP_DANFE = '1';

export interface DadosJahEmitResult {
  readonly idBatch: string;
}

export interface DadosJahNfeConsultResult {
  readonly idDfe?: string;
  readonly idExternal: string;
  readonly dhEmi?: string;
  readonly tpAmb?: string;
  readonly nNF?: string;
  readonly serie?: string;
  readonly chDfe?: string;
  readonly vNF?: string;
  readonly cStat?: string;
  readonly xMotivo?: string;
  readonly nProt?: string;
  readonly dhRecbto?: string;
  readonly situation?: string;
  readonly situationDfe?: string;
  readonly xml?: string;
  readonly pdf?: string;
  readonly xmlLink?: string;
}

export interface DadosJahConsultResponse {
  readonly NFe: DadosJahNfeConsultResult[];
}

export interface DadosJahCancelResult {
  readonly ok?: boolean;
  readonly [key: string]: unknown;
}

/**
 * Authorized-set convention for SEFAZ's `cStat` — `100` ("Autorizado o uso da
 * NF-e") is the standard code across every SEFAZ-backed provider, not a
 * Dados-Jah-specific value. `reconcile` (in `fiscal.service.ts`) treats
 * anything else, or an empty `chDfe`, as a rejection.
 */
export const SEFAZ_AUTHORIZED_CSTAT = '100';

function isMocked(): boolean {
  return !!process.env.MOCK_DADOSJAH;
}

function baseUrl(): string {
  return process.env.DADOSJAH_API_BASE || DEFAULT_BASE_URL;
}

function credentials(): { email: string; password: string } {
  const email = process.env.DADOSJAH_EMAIL;
  const password = process.env.DADOSJAH_PASSWORD;
  if (!email || !password) {
    throw new InfrastructureError('Dados Jah não configurado (DADOSJAH_EMAIL/DADOSJAH_PASSWORD ausente).');
  }
  return { email, password };
}

let cachedToken: { accessToken: string; expiresAt: number } | null = null;

/** Test-only escape hatch — the token cache is module state shared across specs. */
export function __resetDadosJahTokenCacheForTests(): void {
  cachedToken = null;
}

async function doLogin(email: string, password: string): Promise<{ accessToken: string; expiresAt: number }> {
  if (isMocked()) {
    cachedToken = { accessToken: 'mock-dadosjah-token', expiresAt: Date.now() + 3600_000 };
    return cachedToken;
  }

  let res: Response;
  try {
    res = await fetch(`${baseUrl()}/auth/user/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
  } catch {
    throw new ExternalServiceError('Falha ao contatar a Dados Jah.');
  }

  let json: { data?: { accessToken?: string; expiresAt?: string } } | null = null;
  try {
    json = await res.json();
  } catch {
    // fall through — handled by the checks below
  }

  if (!res.ok || !json?.data?.accessToken || !json.data.expiresAt) {
    throw new ExternalServiceError('Falha ao autenticar na Dados Jah.');
  }

  cachedToken = { accessToken: json.data.accessToken, expiresAt: new Date(json.data.expiresAt).getTime() };
  return cachedToken;
}

async function ensureToken(): Promise<{ accessToken: string; expiresAt: number }> {
  const { email, password } = credentials(); // throws InfrastructureError — must not be caught below
  if (cachedToken && cachedToken.expiresAt - TOKEN_SAFETY_MARGIN_MS > Date.now()) {
    return cachedToken;
  }
  return doLogin(email, password);
}

async function request<T>(path: string, init: RequestInit): Promise<T> {
  const { accessToken } = await ensureToken();

  let res: Response;
  try {
    res = await fetch(`${baseUrl()}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        ...init.headers,
      },
    });
  } catch {
    throw new ExternalServiceError('Falha ao contatar a Dados Jah.');
  }

  let json: { data?: T } | null = null;
  try {
    json = await res.json();
  } catch {
    // fall through — handled by the check below
  }

  if (!res.ok || !json || json.data === undefined) {
    throw new ExternalServiceError('Falha ao processar requisição na Dados Jah.');
  }

  return json.data;
}

function mockConsultResult(idExternal: string): DadosJahConsultResponse {
  return {
    NFe: [
      {
        idExternal,
        idDfe: `mock-${idExternal}`,
        nNF: '1',
        serie: '1',
        chDfe: `mock-chave-${idExternal}`,
        cStat: SEFAZ_AUTHORIZED_CSTAT,
        xMotivo: 'Autorizado o uso da NF-e',
        nProt: `mock-protocolo-${idExternal}`,
        dhRecbto: new Date().toISOString(),
        xml: '<nfeProc mock="true"></nfeProc>',
        pdf: 'JVBERi1tb2NrLWRhbmZl',
      },
    ],
  };
}

/**
 * Raw client for the Dados Jah - DFe API. Auth is login-based (JWT, cached
 * and re-fetched near/at expiry) rather than a static token — see design D1.
 * A body-level SEFAZ rejection on `consult` is returned, not thrown; only a
 * network failure or a non-2xx/malformed response raises `ExternalServiceError`.
 */
export class DadosJahService {
  static async login(): Promise<{ accessToken: string; expiresAt: number }> {
    return ensureToken();
  }

  static async emit(payload: Record<string, unknown>): Promise<DadosJahEmitResult> {
    if (isMocked()) {
      const nfe = (payload.NFe as Array<{ idExternal?: string }> | undefined)?.[0];
      return { idBatch: `mock-batch-${nfe?.idExternal ?? crypto.randomUUID()}` };
    }
    return request<DadosJahEmitResult>(`/nfe?tpDanfe=${DEFAULT_TP_DANFE}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  static async consult(params: { idExternal: string }): Promise<DadosJahConsultResponse> {
    if (isMocked()) {
      return mockConsultResult(params.idExternal);
    }
    const qs = new URLSearchParams({ idExternal: params.idExternal, tpDanfe: DEFAULT_TP_DANFE }).toString();
    return request<DadosJahConsultResponse>(`/nfe?${qs}`, { method: 'GET' });
  }

  static async cancel(payload: Record<string, unknown>): Promise<DadosJahCancelResult> {
    if (isMocked()) {
      return { ok: true };
    }
    return request<DadosJahCancelResult>('/nfe/cancel', { method: 'POST', body: JSON.stringify(payload) });
  }

  /** One-time ops call — uploads the A1 certificate. Not exercised by any test; see DEVENVIRONMENT.md. */
  static async uploadCertificate(payload: Record<string, unknown>): Promise<unknown> {
    return request('/certificate', { method: 'POST', body: JSON.stringify(payload) });
  }

  /** One-time ops call — defines the emitter/company config. Not exercised by any test; see DEVENVIRONMENT.md. */
  static async defineEmitter(payload: Record<string, unknown>): Promise<unknown> {
    return request('/emit', { method: 'POST', body: JSON.stringify(payload) });
  }
}
