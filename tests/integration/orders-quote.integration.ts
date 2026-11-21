import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { db } from '@/prisma/db';
import { AuthService } from '@/services/auth.service';
import { hashPassword } from '@/lib/auth/password';
import { POST as quotePOST } from '@/app/api/orders/quote/route';
import { testCategoryId } from './fixtures/category';

const PASSWORD = 'Sup3r-S3cret!';

async function customer(): Promise<{ userId: string; token: string; addressId: string }> {
  const email = `buyer-quote-${crypto.randomUUID()}@test.com`;
  const user = await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'Cliente Teste',
    passwordHash: await hashPassword(PASSWORD),
    role: 'CUSTOMER',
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

  return { userId: user.id, token: accessToken, addressId: address.id };
}

async function seedProduct(): Promise<string> {
  const id = crypto.randomUUID();
  await db.orm.public.Product.create({
    id,
    slug: `slug-${id}`,
    name: 'Óleo Teste',
    categoryId: await testCategoryId('Óleo'),
    tarotCard: 'A Estrela',
    description: 'Item de teste',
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
    price: '100',
    stock: 100,
    updatedAt: new Date(),
  });
  await db.orm.public.Batch.create({
    id: crypto.randomUUID(),
    productId: id,
    totalQuantity: 50,
    availableQuantity: 50,
    preSalePrice: null,
    regularPrice: '100.00',
    status: 'ACTIVE',
  });
  return id;
}

async function seedShippingRule(state: string, price: string): Promise<void> {
  await db.orm.public.ShippingRule.create({
    id: crypto.randomUUID(),
    state,
    price,
    isActive: true,
  });
}

function quote(token: string, body: unknown) {
  return Promise.resolve(
    quotePOST(
      new NextRequest('http://localhost/api/orders/quote', {
        method: 'POST',
        headers: { cookie: `accessToken=${token}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    ),
  );
}

describe('POST /api/orders/quote (DB integration)', () => {
  it('rejects an unauthenticated request', async () => {
    const res = await quote('', { addressId: 'x', couponCodes: [], lines: [] });
    expect(res.status).toBe(401);
  });

  it('returns a valid quote for a real cart and address, computing shipping server-side', async () => {
    const { token, addressId } = await customer();
    const productId = await seedProduct();
    await seedShippingRule('SP', '10.00');

    const res = await quote(token, {
      addressId,
      couponCodes: [],
      lines: [{ productId, quantity: 2 }],
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.subtotal).toBe(200);
    // No product dims are seeded, so the quote falls back to the active
    // ShippingRule flat price for the address's state.
    expect(body.data.shipping).toBe(10);
    expect(body.data.shippingEstimated).toBe(true);
    expect(body.data.shippingOptions).toHaveLength(1);
    expect(body.data.total).toBe(210);
  });

  it('ignores a client-supplied shipping amount in the body', async () => {
    const { token, addressId } = await customer();
    const productId = await seedProduct();
    await seedShippingRule('SP', '10.00');

    const res = await quote(token, {
      addressId,
      couponCodes: [],
      lines: [{ productId, quantity: 1 }],
      shipping: 999999,
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.shipping).toBe(10);
  });

  it('succeeds with an unknown coupon code, simply not applying it', async () => {
    const { token, addressId } = await customer();
    const productId = await seedProduct();

    const res = await quote(token, {
      addressId,
      couponCodes: ['NAOEXISTE'],
      lines: [{ productId, quantity: 1 }],
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.applied).toEqual([]);
    expect(body.data.discount).toBe(0);
  });

  it('reports an existing coupon that misses its minimum subtotal as rejected, with the threshold', async () => {
    const { token, addressId } = await customer();
    const productId = await seedProduct();
    const code = `MIN${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    await db.orm.public.Promotion.create({
      id: crypto.randomUUID(),
      name: 'Cupom 20%',
      code,
      isAutomatic: false,
      discountType: 'PERCENTAGE',
      value: '20',
      targetType: 'CART_TOTAL',
      minimumSubtotal: '400',
      isActive: true,
      updatedAt: new Date(),
    });

    const res = await quote(token, { addressId, couponCodes: [code.toLowerCase()], lines: [{ productId, quantity: 1 }] });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.applied).toEqual([]);
    expect(body.data.rejected).toEqual([{ code, reason: 'MINIMUM_SUBTOTAL', threshold: 400 }]);
  });

  it('lists nothing as rejected for an unknown code or a coupon that applies', async () => {
    const { token, addressId } = await customer();
    const productId = await seedProduct();
    const code = `OK${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    await db.orm.public.Promotion.create({
      id: crypto.randomUUID(),
      name: 'Cupom 10',
      code,
      isAutomatic: false,
      discountType: 'FIXED',
      value: '10',
      targetType: 'CART_TOTAL',
      isActive: true,
      updatedAt: new Date(),
    });

    const res = await quote(token, { addressId, couponCodes: [code, 'NAOEXISTE'], lines: [{ productId, quantity: 1 }] });
    const body = await res.json();
    expect(body.data.applied).toHaveLength(1);
    expect(body.data.rejected).toEqual([]);
  });

  it('rejects an invalid body with a validation error', async () => {
    const { token } = await customer();
    const res = await quote(token, { addressId: '', couponCodes: [], lines: [] });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.code).toBe('VALIDATION_ERROR');
  });

  it('rejects an address that does not belong to the caller', async () => {
    const { token } = await customer();
    const other = await customer();
    const productId = await seedProduct();

    const res = await quote(token, {
      addressId: other.addressId,
      couponCodes: [],
      lines: [{ productId, quantity: 1 }],
    });
    expect(res.status).toBe(404);
  });
});
