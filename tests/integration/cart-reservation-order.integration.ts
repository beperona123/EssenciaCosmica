import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { db } from '@/prisma/db';
import { redis } from '@/lib/redis';
import { AuthService } from '@/services/auth.service';
import { hashPassword } from '@/lib/auth/password';
import { POST as orderPOST } from '@/app/api/orders/route';
import { POST as quotePOST } from '@/app/api/orders/quote/route';
import { PUT as reservationsPUT } from '@/app/api/cart/reservations/route';
import { ReservationService } from '@/services/cart/reservation.service';
import { CART_TOKEN_COOKIE } from '@/lib/constants/cart-reservation';
import { testCategoryId } from './fixtures/category';

const PASSWORD = 'Sup3r-S3cret!';

async function customer(): Promise<{ token: string; addressId: string }> {
  const email = `resv-order-${crypto.randomUUID()}@test.com`;
  const user = await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'Cliente Reserva',
    passwordHash: await hashPassword(PASSWORD),
    role: 'CUSTOMER',
    cpf: '11144477735', // required for POST /api/orders since checkout-shipping-quote
    phone: '11999999999', // required for POST /api/orders since enforce-profile-completeness
    updatedAt: new Date(),
  });
  const { accessToken } = await AuthService.login(email, PASSWORD, '127.0.0.1');
  const address = await db.orm.public.Address.create({
    id: crypto.randomUUID(),
    userId: user.id,
    cep: '01000-000',
    street: 'Rua Teste',
    number: '100',
    district: 'Centro',
    city: 'São Paulo',
    state: 'SP',
    isMain: true,
  });
  return { token: accessToken, addressId: address.id };
}

async function seedBatch(availableQuantity: number): Promise<{ productId: string; batchId: string }> {
  const productId = crypto.randomUUID();
  await db.orm.public.Product.create({
    id: productId,
    slug: `slug-${productId}`,
    name: 'Produto Reserva/Pedido',
    categoryId: await testCategoryId('Óleo'),
    tarotCard: 'O Mundo',
    description: 'teste',
    ingredients: 'Óleos vegetais e essenciais.',
    volume: '10ml',
    netWeight: '9g',
    ritualGuidance: 'Aplique respirando fundo.',
    aromaNotesJson: [{ name: 'Lavanda', description: 'Calmante.' }],
    ritualPrePhrase: 'Antes de aplicar,',
    ritualPhrase: 'respire fundo.',
    ritualComplementaryText: 'Que seja.',
    precautions: 'Evite contato com os olhos.',
    compositionInci: 'Lavandula angustifolia oil',
    price: '50',
    stock: availableQuantity,
    updatedAt: new Date(),
  });
  const batchId = crypto.randomUUID();
  await db.orm.public.Batch.create({
    id: batchId,
    productId,
    totalQuantity: availableQuantity,
    availableQuantity,
    preSalePrice: null,
    regularPrice: '50.00',
    status: 'ACTIVE',
  });
  return { productId, batchId };
}

function hold(cartToken: string, batchId: string, quantity: number) {
  return reservationsPUT(
    new NextRequest('http://localhost/api/cart/reservations', {
      method: 'PUT',
      headers: { 'content-type': 'application/json', cookie: `${CART_TOKEN_COOKIE}=${cartToken}` },
      body: JSON.stringify({ batchId, quantity }),
    }),
  );
}

/** Like the checkout: quote the cart first, then submit the total it showed (`expectedTotal`). */
async function placeOrder(token: string, cartToken: string, body: unknown) {
  const quote = await quotePOST(
    new NextRequest('http://localhost/api/orders/quote', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: `accessToken=${token}` },
      body: JSON.stringify(body),
    }),
  );
  const expectedTotal = quote.status === 200 ? ((await quote.json()).data.total as number) : 0;
  return orderPOST(
    new NextRequest('http://localhost/api/orders', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: `accessToken=${token}; ${CART_TOKEN_COOKIE}=${cartToken}`,
      },
      body: JSON.stringify({ ...(body as Record<string, unknown>), expectedTotal }),
    }),
  );
}

async function batchAvailable(batchId: string): Promise<number> {
  const b = await db.orm.public.Batch.where({ id: batchId }).first();
  return Number(b!.availableQuantity);
}

describe('order creation × cart-stock-reservation', () => {
  it('releases the cart’s holds once the order commits (task 6.1)', async () => {
    const { token, addressId } = await customer();
    const { productId, batchId } = await seedBatch(10);
    const cartToken = crypto.randomUUID();

    await hold(cartToken, batchId, 3);
    expect((await ReservationService.listHolds(cartToken)).holds).toHaveLength(1);

    const res = await placeOrder(token, cartToken, {
      addressId,
      couponCodes: [],
      lines: [{ productId, quantity: 3 }],
      shippingServiceId: 0,
    });
    expect(res.status).toBe(201);

    expect((await ReservationService.listHolds(cartToken)).holds).toHaveLength(0);
    expect(await redis.exists(`resv:cart:${cartToken}`)).toBe(0);
    expect(await batchAvailable(batchId)).toBe(7);
    // The released units are not double-counted against another cart.
    expect(await ReservationService.availableToPromise(batchId, 'someone-else')).toBe(7);
  });

  it('still rejects the order when true stock is insufficient despite a hold (task 6.2)', async () => {
    const { token, addressId } = await customer();
    const { productId, batchId } = await seedBatch(1);
    const cartToken = crypto.randomUUID();

    // A hold for 1 unit exists, but the buyer tries to order 2.
    await hold(cartToken, batchId, 1);

    const res = await placeOrder(token, cartToken, {
      addressId,
      couponCodes: [],
      lines: [{ productId, quantity: 2 }],
      shippingServiceId: 0,
    });

    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('OUT_OF_STOCK');
    expect(await batchAvailable(batchId)).toBe(1); // untouched
  });
});
