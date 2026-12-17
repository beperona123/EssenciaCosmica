import crypto from 'crypto';
import { InfrastructureError, providerFailure } from '@/lib/errors';
import { isSandboxTier, isMockEnabled } from '@/lib/env';
import { parseProviderResponse } from '@/lib/providerContract';
import {
  dadosJahCancelResultSchema,
  dadosJahConsultResponseSchema,
  dadosJahEmitResultSchema,
  dadosJahLoginSchema,
  type DadosJahCancelResult,
  type DadosJahConsultResponse,
  type DadosJahEmitResult,
} from './dados-jah.schema';

export type {
  DadosJahCancelResult,
  DadosJahConsultResponse,
  DadosJahEmitResult,
  DadosJahNfeConsultResult,
} from './dados-jah.schema';

// Host único da API DFe da Dados Jah; homologação vs produção é definido por tpAmb em cada requisição
const DEFAULT_BASE_URL = 'https://api-dfe.dadosjah.com.br/v1';
const TOKEN_SAFETY_MARGIN_MS = 60_000;

// Valor padrão '1' (retrato/normal) exigido na query de emit/consult da Dados Jah
const DEFAULT_TP_DANFE = '1';

export { SEFAZ_AUTHORIZED_CSTAT } from './sefazStatus';
import { SEFAZ_AUTHORIZED_CSTAT } from './sefazStatus';

function isMocked(): boolean {
  return isMockEnabled('MOCK_DADOSJAH');
}

// Override DADOSJAH_API_BASE só é honrado fora de produção
function baseUrl(): string {
  if (!isSandboxTier()) return DEFAULT_BASE_URL;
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

// Limpa o cache de token compartilhado em memória entre specs
export function __resetDadosJahTokenCacheForTests(): void {
  cachedToken = null;
}

async function doLogin(email: string, password: string): Promise<{ accessToken: string; expiresAt: number }> {
  if (isMocked()) {
    const mock = { accessToken: 'mock-dadosjah-token', expiresAt: new Date(Date.now() + 3600_000).toISOString() };
    const login = parseProviderResponse('Dados Jah', dadosJahLoginSchema, mock);
    cachedToken = { accessToken: login.accessToken, expiresAt: new Date(login.expiresAt).getTime() };
    return cachedToken;
  }

  let res: Response;
  try {
    res = await fetch(`${baseUrl()}/auth/user/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
  } catch (cause) {
    throw await providerFailure('DadosJah', 'login', cause, {
      message: 'Falha ao contatar a Dados Jah.',
    });
  }

  if (!res.ok) {
    throw await providerFailure('DadosJah', 'login', res, {
      message: 'Falha ao autenticar na Dados Jah.',
    });
  }

  let json: { data?: unknown } | null = null;
  try {
    json = await res.json();
  } catch {
    // fall through — handled by the checks below
  }

  if (!json?.data) {
    throw await providerFailure('DadosJah', 'login', res, {
      message: 'Falha ao autenticar na Dados Jah.',
      body: json ? JSON.stringify(json) : '',
    });
  }

  const login = parseProviderResponse('Dados Jah', dadosJahLoginSchema, json.data);
  cachedToken = { accessToken: login.accessToken, expiresAt: new Date(login.expiresAt).getTime() };
  return cachedToken;
}

async function ensureToken(): Promise<{ accessToken: string; expiresAt: number }> {
  const { email, password } = credentials(); // throws InfrastructureError — must not be caught below
  if (cachedToken && cachedToken.expiresAt - TOKEN_SAFETY_MARGIN_MS > Date.now()) {
    return cachedToken;
  }
  return doLogin(email, password);
}

/** The raw `data` payload of a successful call — validated by the caller against its contract. */
async function request(operation: string, path: string, init: RequestInit): Promise<unknown> {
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
  } catch (cause) {
    throw await providerFailure('DadosJah', operation, cause, {
      message: 'Falha ao contatar a Dados Jah.',
    });
  }

  if (!res.ok) {
    throw await providerFailure('DadosJah', operation, res, {
      message: 'Falha ao processar requisição na Dados Jah.',
    });
  }

  let json: { data?: unknown } | null = null;
  try {
    json = await res.json();
  } catch {
    // fall through — handled by the check below
  }

  if (!json || json.data === undefined) {
    throw await providerFailure('DadosJah', operation, res, {
      message: 'Falha ao processar requisição na Dados Jah.',
      body: json ? JSON.stringify(json) : '',
    });
  }

  return json.data;
}

function escapePdfText(text: string): string {
  return text.replaceAll('\\', '\\\\').replaceAll('(', '\\(').replaceAll(')', '\\)').replace(/[^\x20-\x7e]/g, ' ');
}

/** Gera um PDF 1.4 mínimo válido (com tabela xref exata) para o DANFE simulado em modo MOCK_DADOSJAH. */
function buildMockDanfePdfBase64(idExternal: string): string {
  const safeRef = escapePdfText(idExternal).slice(0, 64);
  const content = [
    'BT',
    '/F1 18 Tf',
    '50 760 Td',
    '(DANFE SIMULADA - OFFLINE DEMO) Tj',
    '/F1 12 Tf',
    '0 -28 Td',
    '(Essencia Cosmica - Documento auxiliar de teste sem valor fiscal) Tj',
    '0 -22 Td',
    `(Referencia do pedido: ${safeRef}) Tj`,
    '0 -22 Td',
    '(Ambiente: Homologacao / MOCK_DADOSJAH=1) Tj',
    'ET',
  ].join('\n');

  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    `5 0 obj\n<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream\nendobj\n`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += obj;
  }
  const xrefOffset = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${offsets.length}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1').toString('base64');
}

/** `MOCK_DADOSJAH`'s canned consult body — the raw payload, validated like a real one. */
function mockConsultResult(idExternal: string): unknown {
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
        xml: `<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00" mock="true"><NFe><infNFe Id="NFe-mock-${idExternal}"><ide><xJust>NF-e simulada em modo OFFLINE_DEMO</xJust></ide></infNFe></NFe></nfeProc>`,
        pdf: buildMockDanfePdfBase64(idExternal),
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
    let raw: unknown;
    if (isMocked()) {
      const nfe = (payload.NFe as Array<{ idExternal?: string }> | undefined)?.[0];
      raw = { idBatch: `mock-batch-${nfe?.idExternal ?? crypto.randomUUID()}` };
    } else {
      raw = await request('emit', `/nfe?tpDanfe=${DEFAULT_TP_DANFE}`, { method: 'POST', body: JSON.stringify(payload) });
    }
    return parseProviderResponse('Dados Jah', dadosJahEmitResultSchema, raw);
  }

  static async consult(params: { idExternal: string }): Promise<DadosJahConsultResponse> {
    let raw: unknown;
    if (isMocked()) {
      raw = mockConsultResult(params.idExternal);
    } else {
      const qs = new URLSearchParams({ idExternal: params.idExternal, tpDanfe: DEFAULT_TP_DANFE }).toString();
      raw = await request('consult', `/nfe?${qs}`, { method: 'GET' });
    }
    return parseProviderResponse('Dados Jah', dadosJahConsultResponseSchema, raw);
  }

  /**
   * Recovers the DANFE (`NFe[].pdf`, base64) of an issued NF-e by `idExternal`. The consult answer sometimes
   * carries an empty `pdf` (2026-11-30); this endpoint answers in the same `data.NFe[]` shape.
   */
  static async danfe(params: { idExternal: string }): Promise<DadosJahConsultResponse> {
    let raw: unknown;
    if (isMocked()) {
      raw = mockConsultResult(params.idExternal);
    } else {
      const qs = new URLSearchParams({ idExternal: params.idExternal, tpDanfe: DEFAULT_TP_DANFE }).toString();
      raw = await request('danfe', `/nfe/danfe?${qs}`, { method: 'GET' });
    }
    return parseProviderResponse('Dados Jah', dadosJahConsultResponseSchema, raw);
  }

  /** Recovers the XML (`NFe[].xml`) of an issued NF-e by `idExternal`, same shape as `danfe`. */
  static async xml(params: { idExternal: string }): Promise<DadosJahConsultResponse> {
    let raw: unknown;
    if (isMocked()) {
      raw = mockConsultResult(params.idExternal);
    } else {
      const qs = new URLSearchParams({ idExternal: params.idExternal }).toString();
      raw = await request('xml', `/nfe/xml?${qs}`, { method: 'GET' });
    }
    return parseProviderResponse('Dados Jah', dadosJahConsultResponseSchema, raw);
  }

  static async cancel(payload: Record<string, unknown>): Promise<DadosJahCancelResult> {
    const raw = isMocked()
      ? { ok: true }
      : await request('cancel', '/nfe/cancel', { method: 'POST', body: JSON.stringify(payload) });
    return parseProviderResponse('Dados Jah', dadosJahCancelResultSchema, raw);
  }

  /** One-time ops call — uploads the A1 certificate. Not exercised by any test; see DEVENVIRONMENT.md. */
  static async uploadCertificate(payload: Record<string, unknown>): Promise<unknown> {
    return request('uploadCertificate', '/certificate', { method: 'POST', body: JSON.stringify(payload) });
  }

  /** One-time ops call — defines the emitter/company config. Not exercised by any test; see DEVENVIRONMENT.md. */
  static async defineEmitter(payload: Record<string, unknown>): Promise<unknown> {
    return request('defineEmitter', '/emit', { method: 'POST', body: JSON.stringify(payload) });
  }
}
