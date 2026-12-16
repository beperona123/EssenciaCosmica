import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { z } from 'zod';
import { apiHandler } from '@/lib/apiHandler';
import { ValidationError, ServiceUnavailableError } from '@/lib/errors';
import { assertStoreLaunched } from '@/lib/adminGuard';
import { verifyAccessToken } from '@/lib/auth/jwt';
import { resolveSellableBatch } from '@/services/orders/resolveBatch';
import { ReservationService } from '@/services/cart/reservation.service';
import { RateLimiter } from '@/lib/rateLimiter';
import { getClientIp } from '@/lib/getClientIp';
import {
  CART_RESERVATION_TTL_SECONDS,
  CART_TOKEN_COOKIE,
  CART_TOKEN_COOKIE_MAX_AGE_SECONDS,
  MAX_UNITS_PER_PRODUCT,
  RESERVATION_NEW_CARTS_PER_HOUR,
  RESERVATION_WRITES_PER_15_MIN,
} from '@/lib/constants/cart-reservation';

/**
 * Reservas temporárias de estoque por carrinho via cookie httpOnly `cartToken` (sem exigir login).
 * `userId` é gravado apenas para visibilidade no admin quando há sessão ativa, nunca como chave da reserva.
 */

const putSchema = z
  .object({
    batchId: z.string().min(1).optional(),
    productId: z.string().min(1).optional(),
    quantity: z.number().int().min(0),
  })
  .refine((v) => v.batchId || v.productId, {
    message: 'batchId ou productId é obrigatório.',
  });

const cookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax' as const,
  path: '/',
  maxAge: CART_TOKEN_COOKIE_MAX_AGE_SECONDS,
};

async function userIdFromRequest(req: NextRequest): Promise<string | null> {
  const token = req.cookies.get('accessToken')?.value;
  if (!token) return null;
  const payload = await verifyAccessToken(token, { audience: 'storefront' });
  return payload?.userId ?? null;
}

export const PUT = apiHandler(async (req: NextRequest) => {
  await assertStoreLaunched(req);

  // Aplica rate limit por IP antes de ler o corpo ou cunhar cartToken para impedir travamento de estoque sem sessão
  const ip = getClientIp(req);
  const existingToken = req.cookies.get(CART_TOKEN_COOKIE)?.value;
  if (!existingToken) {
    await RateLimiter.check({
      prefix: 'cart_reservation_new',
      ip,
      ipLimit: RESERVATION_NEW_CARTS_PER_HOUR,
      windowSeconds: 3600,
      customMessage: 'Muitos carrinhos criados em pouco tempo. Tente novamente mais tarde.',
    });
  }
  await RateLimiter.check({
    prefix: 'cart_reservation_write',
    ip,
    ipLimit: RESERVATION_WRITES_PER_15_MIN,
    windowSeconds: 900,
    customMessage: 'Muitas alterações no carrinho em pouco tempo. Aguarde alguns minutos e tente novamente.',
  });

  const body = await req.json().catch(() => null);
  const parsed = putSchema.safeParse(body);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos.');
  }

  const cartToken = existingToken ?? crypto.randomUUID();

  const batchId = parsed.data.batchId
    ? parsed.data.batchId
    : (await resolveSellableBatch(parsed.data.productId!)).id;

  const userId = await userIdFromRequest(req);

  const grant = await ReservationService.grant(cartToken, userId, batchId, parsed.data.quantity);
  await ReservationService.refreshAll(cartToken);

  const res = NextResponse.json(
    {
      batchId,
      granted: grant.granted,
      requested: grant.requested,
      expiresAt: grant.expiresAt,
      shortfall: Math.max(0, grant.requested - grant.granted),
      maxPerProduct: MAX_UNITS_PER_PRODUCT,
      limitReached: grant.limitReached,
    },
    { status: 200 },
  );
  if (!existingToken) res.cookies.set(CART_TOKEN_COOKIE, cartToken, cookieOptions);
  return res;
});

export const GET = apiHandler(async (req: NextRequest) => {
  await assertStoreLaunched(req);
  const existingToken = req.cookies.get(CART_TOKEN_COOKIE)?.value;
  const ttlSeconds = CART_RESERVATION_TTL_SECONDS;
  const empty = { holds: [], soonestExpiresAt: null, ttlSeconds };

  if (!existingToken) {
    return NextResponse.json(empty, { status: 200 });
  }

  try {
    const result = await ReservationService.listHolds(existingToken);
    return NextResponse.json({ ...result, ttlSeconds }, { status: 200 });
  } catch (err) {
    // Falha fechado para não exibir cronômetro obsoleto quando o Redis estiver indisponível
    if (err instanceof ServiceUnavailableError) {
      return NextResponse.json(empty, { status: 200 });
    }
    throw err;
  }
});
