import { db } from '@/prisma/db';
import { InfrastructureError } from '@/lib/errors';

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
  nfeAmbiente: string;
  nfeSerie: number;
  superFreteEnvironment: string;
  superFreteFromCep: string;
  superFretePlatformName: string;
  superFreteContactEmail: string;
  defaultServiceIds: string;
  insuranceDefaultEnabled: boolean;
  adminNotificationEmail: string | null;
  packingFillFactor: string | number;
  packingMaxBoxes: number;
  walletLowBalanceThreshold: string | number | null;
  concurrentLabelCap: number;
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
  nfeAmbiente: 'homologacao',
  nfeSerie: 1,
  superFreteEnvironment: 'sandbox',
  superFreteFromCep: '',
  superFretePlatformName: '',
  superFreteContactEmail: '',
  defaultServiceIds: '',
  insuranceDefaultEnabled: false,
  adminNotificationEmail: null,
  packingFillFactor: '1.30',
  packingMaxBoxes: 3,
  walletLowBalanceThreshold: null,
  concurrentLabelCap: 5,
};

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

/** Returns the store configuration, cached in-process for `__CACHE_TTL_MS`. */
export async function get(): Promise<StoreConfig> {
  if (cache && cache.expiresAt > Date.now()) return cache.value;

  const value = await loadOrSeed();
  cache = { value, expiresAt: Date.now() + __CACHE_TTL_MS };
  return value;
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

/**
 * Throws `InfrastructureError` when a field a shipping/fiscal operation
 * cannot proceed without (`cnpj`, `superFreteFromCep`) is still blank —
 * fails closed rather than letting an operation run against an unconfigured
 * store.
 */
export async function assertConfigured(): Promise<void> {
  const config = await get();
  if (!config.cnpj || !config.superFreteFromCep) {
    throw new InfrastructureError('Configuração da loja incompleta.');
  }
}
