// Sem cache nem Redis aqui para que scripts/cep-live-check.ts exercite o parsing puro

import { logError } from '@/lib/log';

export interface CepAddress {
  // 8 dígitos sem hífen
  cep: string;
  // Vazio em CEPs gerais de cidade inteira
  street: string;
  neighborhood: string;
  city: string;
  state: string;
  ibge?: string;
}

export type ProviderAnswer = { status: 'found'; address: CepAddress } | { status: 'not_found' } | { status: 'failed' };

const TIMEOUT_MS = 3000;

function address(raw: { cep: string; street?: string; neighborhood?: string; city?: string; state?: string; ibge?: string }): CepAddress {
  return {
    cep: raw.cep,
    street: (raw.street ?? '').trim(),
    neighborhood: (raw.neighborhood ?? '').trim(),
    city: (raw.city ?? '').trim(),
    state: (raw.state ?? '').trim().toUpperCase(),
    ...(raw.ibge ? { ibge: raw.ibge } : {}),
  };
}

function sanitizeProviderUrl(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.protocol}//${parsed.host}${parsed.pathname.replace(/\d{8}/g, '[REDACTED]')}`;
  } catch {
    return url.replace(/\d{8}/g, '[REDACTED]');
  }
}

async function fetchJson(url: string): Promise<{ status: number; body: unknown } | null> {
  const sanitizedUrl = sanitizeProviderUrl(url);
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { Accept: 'application/json' } });
    let body: unknown = null;
    try {
      body = await res.json();
    } catch (error) {
      logError('cepProviders', `${sanitizedUrl} answered ${res.status} without JSON`, error);
      body = null;
    }
    return { status: res.status, body };
  } catch (error) {
    logError('cepProviders', `${sanitizedUrl} failed`, error);
    return null;
  }
}

export async function queryViaCep(cep: string): Promise<ProviderAnswer> {
  const res = await fetchJson(`https://viacep.com.br/ws/${cep}/json/`);
  if (!res || res.status !== 200) return { status: 'failed' };
  const body = res.body as Record<string, unknown> | null;
  if (!body) return { status: 'failed' };
  if (body.erro === true || body.erro === 'true') return { status: 'not_found' };
  if (typeof body.localidade !== 'string' || typeof body.uf !== 'string') return { status: 'failed' };
  return {
    status: 'found',
    address: address({
      cep,
      street: body.logradouro as string | undefined,
      neighborhood: body.bairro as string | undefined,
      city: body.localidade,
      state: body.uf,
      ibge: typeof body.ibge === 'string' && body.ibge ? body.ibge : undefined,
    }),
  };
}

export async function queryBrasilApi(cep: string): Promise<ProviderAnswer> {
  const res = await fetchJson(`https://brasilapi.com.br/api/cep/v2/${cep}`);
  if (!res) return { status: 'failed' };
  // 404 na BrasilAPI também ocorre quando todas as fontes falham; o chamador só trata como not_found se ViaCEP já confirmou
  if (res.status === 404) return { status: 'not_found' };
  if (res.status !== 200) return { status: 'failed' };
  const body = res.body as Record<string, unknown> | null;
  if (!body || typeof body.city !== 'string' || typeof body.state !== 'string') return { status: 'failed' };
  const ibge = body.ibge as { city?: string } | string | undefined;
  return {
    status: 'found',
    address: address({
      cep,
      street: body.street as string | undefined,
      neighborhood: body.neighborhood as string | undefined,
      city: body.city,
      state: body.state,
      ibge: typeof ibge === 'string' ? ibge : ibge?.city,
    }),
  };
}

