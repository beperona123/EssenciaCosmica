import { db } from '@/prisma/db';
import { hasSellableProductWithCompleteData } from '@/services/products/sellability.service';
import { ConflictError, InfrastructureError } from '@/lib/errors';

/**
 * The single `StoreConfig` row's non-secret fiscal + carrier configuration
 * and shipping/fiscal tunables — see `openspec/specs/store-config/spec.md`.
 * Secrets (`SUPERFRETE_TOKEN`, `DADOSJAH_EMAIL`/`DADOSJAH_PASSWORD`, …) are never part of this
 * shape; they stay in environment variables.
 */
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

/** Fields an admin may `PATCH`. Never `id` / `singleton` / timestamps. */
export type StoreConfigUpdateInput = Partial<
  Omit<StoreConfig, 'id' | 'singleton' | 'createdAt' | 'updatedAt'>
>;

const SINGLETON_ID = 'store';

/** Short in-process TTL — config changes rarely; see design.md D1 risk notes. */
export const __CACHE_TTL_MS = 30_000;

/**
 * Unmistakable placeholder seeded for `superFretePlatformName` — ASCII-only,
 * since it is sent verbatim in every SuperFrete request's `User-Agent`
 * header. `assertConfigured()` treats this sentinel the same as blank.
 */
export const PLACEHOLDER_SUPERFRETE_PLATFORM_NAME = 'PLACEHOLDER - substituir em /admin/config';

/**
 * Unmistakable placeholder seeded for `superFreteContactEmail` — `.invalid`
 * is the IANA-reserved TLD (RFC 2606) for exactly this purpose: guaranteed
 * non-deliverable and self-documenting. `assertConfigured()` treats this
 * sentinel the same as blank.
 */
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

/**
 * Store-config fields that fall back to an environment variable when the
 * stored value is blank, null, or still its seeded placeholder (store-config
 * "Blank configuration fields fall back to environment values";
 * `environment-tiers` D7). A stored value always wins. Applies in every tier.
 */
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

/** The stored row with every unset fallback-eligible field filled from its environment variable. */
function withEnvFallbacks(stored: StoreConfig): StoreConfig {
  const effective = { ...stored };
  for (const [field, variable] of Object.entries(ENV_FALLBACKS) as [keyof typeof ENV_FALLBACKS, string][]) {
    const fromEnv = process.env[variable]?.trim();
    if (fromEnv && isUnset(effective[field])) effective[field] = fromEnv;
  }
  return effective;
}

/**
 * The DB-less CI live-check job runs with no `DATABASE_URL` at all: skip the
 * read and resolve from defaults plus environment alone (design D7).
 */
function defaultsWithoutDatabase(): StoreConfig {
  const now = new Date();
  return { id: SINGLETON_ID, singleton: true, ...DEFAULTS, createdAt: now, updatedAt: now };
}

async function loadStored(): Promise<StoreConfig> {
  return process.env.DATABASE_URL ? loadOrSeed() : defaultsWithoutDatabase();
}

let cache: { value: StoreConfig; expiresAt: number } | null = null;

/**
 * Reads the singleton row, seeding it with defaults on first run (a fresh
 * database never has one). Concurrent first-run seeds race on the
 * `singleton` unique constraint — the loser's `create` rejects and simply
 * re-reads the winner's row.
 */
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
 * Returns the *effective* store configuration (stored values, with blank ones
 * filled from their environment fallbacks), cached in-process for
 * `__CACHE_TTL_MS`. The stored row is what's cached; fallbacks are applied on
 * every read.
 */
export async function get(): Promise<StoreConfig> {
  if (!cache || cache.expiresAt <= Date.now()) {
    cache = { value: await loadStored(), expiresAt: Date.now() + __CACHE_TTL_MS };
  }
  return withEnvFallbacks(cache.value);
}

/**
 * The stored configuration exactly as saved, without environment fallbacks —
 * what the admin form reads, so saving it never persists an env value.
 */
export async function getStored(): Promise<StoreConfig> {
  return loadOrSeed();
}

/**
 * Reads the effective store configuration straight from the DB, bypassing the
 * in-process cache. Next.js builds this module into separate bundles for
 * Route Handlers and Server Component renders, so the module-level `cache`
 * populated by one is not reliably visible to (or bustable from) the other —
 * `update()`'s cache bust can't be trusted to reach every render path.
 * Callers that already sit behind their own request-scoped or page-level
 * caching (e.g. the Footer, behind Next's ISR `revalidate`) should use this
 * instead of `get()` to avoid serving a stale cached value indefinitely.
 */
export async function getFresh(): Promise<StoreConfig> {
  return withEnvFallbacks(await loadStored());
}

/**
 * Test-only: clears the in-process cache. The cache is a module-level
 * singleton that outlives any one test's DB transaction/truncate, so
 * integration tests that reset the database between cases must also call
 * this — otherwise a later test can read a cached row for data an earlier
 * test already wiped. Never call from application code.
 */
export function __resetCacheForTests(): void {
  cache = null;
}

/**
 * Applies a partial update to the singleton row and busts the cache. Ensures
 * the row exists first (the same first-run guard as `get()`) — an admin may
 * `PATCH` before any `GET` ever ran, and the spec requires no code path ever
 * reads or writes a missing configuration.
 */
export async function update(patch: StoreConfigUpdateInput): Promise<StoreConfig> {
  await loadOrSeed();

  const updated = await db.orm.public.StoreConfig.where({ id: SINGLETON_ID }).update({
    ...patch,
    updatedAt: new Date(),
  });
  cache = null;
  if (!updated) {
    // The row vanished between the seed above and this write — not a normal
    // first-run condition (that's handled by loadOrSeed()).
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

/**
 * Throws `InfrastructureError` when a field a shipping/fiscal operation
 * cannot proceed without (`cnpj`, `superFreteFromCep`, the fiscal identity/
 * address fields) is still blank, or when a SuperFrete identity field is
 * still its seeded placeholder — fails closed rather than letting an
 * operation run against an unconfigured store.
 */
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

/** AD35: the storefront shows how to reach the store (e-mail plus a social or WhatsApp link). */
export function isContactComplete(config: StoreConfig): boolean {
  return Boolean(config.contactEmail?.trim()) && Boolean(config.whatsappUrl || config.instagramUrl || config.tiktokUrl);
}

/**
 * Evaluates whether the store meets all readiness criteria required for launch:
 * - Store configuration is complete and non-placeholder
 * - A product is on sale with complete media and fiscal fields (product-media-required-to-sell)
 * - A contact e-mail and at least one social or WhatsApp link (AD35)
 * - At least one active category exists
 * - At least one active, non-placeholder packaging option exists
 */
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

/**
 * Marks the store as officially launched if all readiness criteria pass.
 * Rejects with `ConflictError` if any readiness check fails.
 */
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
