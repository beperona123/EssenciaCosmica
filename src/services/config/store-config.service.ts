import { db } from '@/prisma/db';
import { hasSellableProductWithCompleteData } from '@/services/products/sellability.service';
import { ConflictError, InfrastructureError } from '@/lib/errors';

// Configuração singleton não-secreta (fiscal, frete e loja); segredos ficam em variáveis de ambiente
export interface StoreConfig {
  id: string;
  singleton: boolean;
  cnpj: string;
  razaoSocial: string;
  nomeFantasia: string | null;
  inscricaoEstadual: string;
  regimeTributario: number;
  logradouro: string;
  numero: string;
  complemento: string | null;
  bairro: string;
  municipio: string;
  municipioIbge: string | null;
  cep: string;
  uf: string;
  nfeSerie: number;
  superFreteFromCep: string;
  superFretePlatformName: string;
  superFreteContactEmail: string;
  defaultServiceIds: string;
  insuranceDefaultEnabled: boolean;
  adminNotificationEmail: string | null;
  whatsappUrl: string | null;
  instagramUrl: string | null;
  tiktokUrl: string | null;
  contactEmail: string | null;
  packingFillFactor: string | number;
  packingMaxBoxes: number;
  walletLowBalanceThreshold: string | number | null;
  concurrentLabelCap: number;
  isLaunched: boolean;
  launchedAt: string | Date | null;
  createdAt: string | Date;
  updatedAt: string | Date;
}

export type StoreConfigUpdateInput = Partial<
  Omit<StoreConfig, 'id' | 'singleton' | 'createdAt' | 'updatedAt'>
>;

const SINGLETON_ID = 'store';

export const __CACHE_TTL_MS = 30_000;

// Placeholder ASCII-only enviado no header User-Agent da SuperFrete; assertConfigured() trata como vazio
export const PLACEHOLDER_SUPERFRETE_PLATFORM_NAME = 'PLACEHOLDER - substituir em /admin/config';

// Placeholder com TLD .invalid (RFC 2606) não-entregável; assertConfigured() trata como vazio
export const PLACEHOLDER_SUPERFRETE_CONTACT_EMAIL = 'placeholder-configurar@exemplo.invalid';

const DEFAULTS: Omit<StoreConfig, 'id' | 'singleton' | 'createdAt' | 'updatedAt'> = {
  cnpj: '',
  razaoSocial: '',
  nomeFantasia: null,
  inscricaoEstadual: '',
  regimeTributario: 1,
  logradouro: '',
  numero: '',
  complemento: null,
  bairro: '',
  municipio: '',
  municipioIbge: null,
  cep: '',
  uf: '',
  nfeSerie: 1,
  superFreteFromCep: '',
  superFretePlatformName: PLACEHOLDER_SUPERFRETE_PLATFORM_NAME,
  superFreteContactEmail: PLACEHOLDER_SUPERFRETE_CONTACT_EMAIL,
  defaultServiceIds: '1,2',
  insuranceDefaultEnabled: false,
  adminNotificationEmail: null,
  whatsappUrl: null,
  instagramUrl: null,
  tiktokUrl: null,
  contactEmail: null,
  packingFillFactor: '1.30',
  packingMaxBoxes: 3,
  walletLowBalanceThreshold: null,
  concurrentLabelCap: 5,
  isLaunched: false,
  launchedAt: null,
};

// Fallback para variável de ambiente quando o valor salvo é vazio, nulo ou placeholder (valor salvo sempre vence)
const ENV_FALLBACKS = {
  cnpj: 'STORE_CNPJ',
  razaoSocial: 'STORE_RAZAO_SOCIAL',
  nomeFantasia: 'STORE_NOME_FANTASIA',
  inscricaoEstadual: 'STORE_INSCRICAO_ESTADUAL',
  logradouro: 'STORE_LOGRADOURO',
  numero: 'STORE_NUMERO',
  complemento: 'STORE_COMPLEMENTO',
  bairro: 'STORE_BAIRRO',
  municipio: 'STORE_MUNICIPIO',
  municipioIbge: 'STORE_MUNICIPIO_IBGE',
  cep: 'STORE_CEP',
  uf: 'STORE_UF',
  superFreteFromCep: 'SUPERFRETE_FROM_CEP',
  superFretePlatformName: 'SUPERFRETE_PLATFORM_NAME',
  superFreteContactEmail: 'SUPERFRETE_CONTACT_EMAIL',
} as const satisfies Partial<Record<keyof StoreConfig, string>>;

const PLACEHOLDERS: ReadonlySet<string> = new Set([
  PLACEHOLDER_SUPERFRETE_PLATFORM_NAME,
  PLACEHOLDER_SUPERFRETE_CONTACT_EMAIL,
]);

function isUnset(value: string | null): boolean {
  return value === null || value.trim() === '' || PLACEHOLDERS.has(value);
}

function withEnvFallbacks(stored: StoreConfig): StoreConfig {
  const effective = { ...stored };
  for (const [field, variable] of Object.entries(ENV_FALLBACKS) as [keyof typeof ENV_FALLBACKS, string][]) {
    const fromEnv = process.env[variable]?.trim();
    if (fromEnv && isUnset(effective[field])) effective[field] = fromEnv;
  }
  return effective;
}

// Jobs de CI sem DATABASE_URL resolvem apenas defaults e variáveis de ambiente
function defaultsWithoutDatabase(): StoreConfig {
  const now = new Date();
  return { id: SINGLETON_ID, singleton: true, ...DEFAULTS, createdAt: now, updatedAt: now };
}

async function loadStored(): Promise<StoreConfig> {
  return process.env.DATABASE_URL ? loadOrSeed() : defaultsWithoutDatabase();
}

let cache: { value: StoreConfig; expiresAt: number } | null = null;

// Cria o singleton na primeira execução; em corrida na unique constraint de singleton, relê a linha vencedora
async function loadOrSeed(): Promise<StoreConfig> {
  const existing = await db.orm.public.StoreConfig.first({ id: SINGLETON_ID });
  if (existing) return existing;

  try {
    return await db.orm.public.StoreConfig.create({
      id: SINGLETON_ID,
      singleton: true,
      ...DEFAULTS,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  } catch {
    const row = await db.orm.public.StoreConfig.first({ id: SINGLETON_ID });
    if (row) return row;
    throw new InfrastructureError('Não foi possível inicializar a configuração da loja.');
  }
}

/**
 * Retorna a configuração efetiva com cache em memória por `__CACHE_TTL_MS`.
 * Armazena a linha bruta em cache e aplica fallbacks de ambiente a cada leitura.
 */
export async function get(): Promise<StoreConfig> {
  if (!cache || cache.expiresAt <= Date.now()) {
    cache = { value: await loadStored(), expiresAt: Date.now() + __CACHE_TTL_MS };
  }
  return withEnvFallbacks(cache.value);
}

// Retorna exatamente o que está salvo sem fallbacks de ambiente para o formulário admin não persistir env vars
export async function getStored(): Promise<StoreConfig> {
  return loadOrSeed();
}

/**
 * Lê a configuração efetiva direto do banco, ignorando o cache em memória.
 * Next.js empacota este módulo em bundles separados para Route Handlers e Server Components,
 * então a invalidação em `update()` não alcança outros bundles; use em callers com cache próprio (ex.: ISR).
 */
export async function getFresh(): Promise<StoreConfig> {
  return withEnvFallbacks(await loadStored());
}

// Limpa o cache de módulo entre testes de integração que truncam o banco
export function __resetCacheForTests(): void {
  cache = null;
}

// Garante a criação do singleton antes do PATCH caso nenhuma leitura tenha ocorrido antes
export async function update(patch: StoreConfigUpdateInput): Promise<StoreConfig> {
  await loadOrSeed();

  const updated = await db.orm.public.StoreConfig.where({ id: SINGLETON_ID }).update({
    ...patch,
    updatedAt: new Date(),
  });
  cache = null;
  if (!updated) {
    // Linha sumiu entre o seed acima e a escrita (não é condição normal de primeira execução)
    throw new InfrastructureError('Configuração da loja ainda não foi inicializada.');
  }
  return updated;
}

export function isConfigComplete(config: StoreConfig): boolean {
  return !(
    !config.cnpj ||
    !config.superFreteFromCep ||
    !config.razaoSocial ||
    !config.inscricaoEstadual ||
    !config.logradouro ||
    !config.numero ||
    !config.bairro ||
    !config.municipio ||
    !config.cep ||
    !config.uf ||
    config.superFretePlatformName === PLACEHOLDER_SUPERFRETE_PLATFORM_NAME ||
    config.superFreteContactEmail === PLACEHOLDER_SUPERFRETE_CONTACT_EMAIL
  );
}

// Falha fechado com InfrastructureError se algum campo fiscal ou de frete obrigatório estiver vazio ou placeholder
export async function assertConfigured(): Promise<void> {
  const config = await get();
  if (!isConfigComplete(config)) {
    throw new InfrastructureError('Configuração da loja incompleta.');
  }
}

export interface LaunchReadiness {
  isReady: boolean;
  isLaunched: boolean;
  launchedAt: string | Date | null;
  checks: {
    config: boolean;
    product: boolean;
    category: boolean;
    packaging: boolean;
    contact: boolean;
  };
}

export function isContactComplete(config: StoreConfig): boolean {
  return Boolean(config.contactEmail?.trim()) && Boolean(config.whatsappUrl || config.instagramUrl || config.tiktokUrl);
}

export async function getLaunchReadiness(): Promise<LaunchReadiness> {
  const config = await get();
  const configReady = isConfigComplete(config);

  const productReady = await hasSellableProductWithCompleteData();
  const contactReady = isContactComplete(config);

  const category = await db.orm.public.Category.where({ isActive: true }).first();
  const categoryReady = Boolean(category);

  const packaging = await db.orm.public.PackagingOption.where({ isActive: true, isPlaceholder: false }).first();
  const packagingReady = Boolean(packaging);

  const isReady = configReady && productReady && categoryReady && packagingReady && contactReady;

  return {
    isReady,
    isLaunched: config.isLaunched,
    launchedAt: config.launchedAt,
    checks: {
      config: configReady,
      product: productReady,
      category: categoryReady,
      packaging: packagingReady,
      contact: contactReady,
    },
  };
}

export async function isStoreLaunched(): Promise<boolean> {
  const config = await get();
  return Boolean(config.isLaunched);
}

export async function launchStore(): Promise<StoreConfig> {
  const readiness = await getLaunchReadiness();
  if (!readiness.isReady) {
    throw new ConflictError('A loja não atende a todos os critérios para lançamento.');
  }

  const now = new Date();
  return update({
    isLaunched: true,
    launchedAt: readiness.launchedAt ? String(readiness.launchedAt) : now.toISOString(),
  });
}
