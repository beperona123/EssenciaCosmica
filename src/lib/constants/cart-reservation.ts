/**
 * Namespace `resv:*` de reserva de estoque no Redis:
 * - `resv:hold:{batchId}:{cartToken}` (string, EX=TTL): fonte autoritativa da reserva ativa.
 * - `resv:batch:{batchId}` (hash, sem TTL): índice enumerável (`cartToken -> qty:expiresAtEpoch:userId`) para evitar `SCAN`, limpo sob demanda com `HDEL`.
 * - `resv:cart:{cartToken}` (set, EX=TTL): lotes retidos pelo carrinho para refresh e leitura em O(holds).
 */

import { positiveIntFromEnv } from './api-limits';

export const CART_RESERVATION_TTL_SECONDS = (() => {
  const raw = process.env.CART_RESERVATION_TTL_SECONDS;
  const parsed = raw ? Number.parseInt(raw, 10) : NaN;
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 1800;
})();

export const CART_TOKEN_COOKIE = 'cartToken';

// Cookie opaco de longa duração e independente de autenticação
export const CART_TOKEN_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

export const resvHoldKey = (batchId: string, cartToken: string) =>
  `resv:hold:${batchId}:${cartToken}`;

export const resvBatchKey = (batchId: string) => `resv:batch:${batchId}`;

export const resvCartKey = (cartToken: string) => `resv:cart:${cartToken}`;

// Regra fixa de negócio para o teto de unidades por produto somando todos os lotes (não configurável por env)
export const MAX_UNITS_PER_PRODUCT = 5;

// Limites por IP propositalmente folgados por causa de CGNAT em operadoras móveis (sobrescritos no ambiente E2E)
export const RESERVATION_NEW_CARTS_PER_HOUR = positiveIntFromEnv('CART_RESERVATION_NEW_CARTS_PER_HOUR', 30);
export const RESERVATION_WRITES_PER_15_MIN = positiveIntFromEnv('CART_RESERVATION_WRITES_PER_15_MIN', 120);
