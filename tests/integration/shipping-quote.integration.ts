import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { db } from '@/prisma/db';
import { POST as shippingQuotePOST } from '@/app/api/shipping/quote/route';
import { ShippingQuoteService } from '@/services/shipping/shipping-quote.service';
import { testCategoryId } from './fixtures/category';

async function seedProduct(
  batchOver: {
    status?: 'DRAFT' | 'PRE_SALE' | 'ACTIVE' | 'SOLD_OUT';
    preSalePrice?: string | null;
    regularPrice?: string;
  } = {},
): Promise<string> {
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
    preSalePrice: batchOver.preSalePrice ?? null,
    regularPrice: batchOver.regularPrice ?? '100.00',
    status: batchOver.status ?? 'ACTIVE',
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

function shippingQuote(body: unknown) {
  return Promise.resolve(
    shippingQuotePOST(
      new NextRequest('http://localhost/api/shipping/quote', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    ),
  );
}

describe('POST /api/shipping/quote (DB integration)', () => {
  it('requires no authentication', async () => {
    const productId = await seedProduct();
    const res = await shippingQuote({ cep: '20040-020', lines: [{ productId, quantity: 1 }] });
    expect(res.status).toBe(200);
  });

  it('returns the flat fallback option for a state with an active ShippingRule (no product dims seeded)', async () => {
    const productId = await seedProduct();
    await seedShippingRule('RJ', '18.50');

    const res = await shippingQuote({ cep: '20040-020', lines: [{ productId, quantity: 1 }] });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.estimated).toBe(true);
    expect(body.data.options).toEqual([
      expect.objectContaining({ serviceId: 0, name: 'Entrega padrão', price: 18.5, estimated: true }),
    ]);
  });

  it('rejects a malformed CEP with a validation error, without touching the DB', async () => {
    const productId = await seedProduct();
    const res = await shippingQuote({ cep: '123', lines: [{ productId, quantity: 1 }] });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.code).toBe('VALIDATION_ERROR');
  });

  it('rejects an empty lines array', async () => {
    const res = await shippingQuote({ cep: '20040-020', lines: [] });
    expect(res.status).toBe(400);
  });

  /**
   * `jest` isn't an ambient global under this ESM integration config (see
   * orders-pix.integration.ts's note above), so `jest.spyOn` isn't available
   * — monkey-patch the static method directly and restore it in `finally`.
   */
  async function capturedDeclaredValue(productId: string): Promise<number> {
    const original = ShippingQuoteService.quoteForCart;
    let captured: number | undefined;
    ShippingQuoteService.quoteForCart = ((input: Parameters<typeof original>[0]) => {
      captured = input.declaredValue;
      return original.call(ShippingQuoteService, input);
    }) as typeof original;
    try {
      await shippingQuote({ cep: '20040-020', lines: [{ productId, quantity: 2 }] });
    } finally {
      ShippingQuoteService.quoteForCart = original;
    }
    return captured!;
  }

  it('declared value uses the launched price, not a leftover pre-sale price, for an ACTIVE batch', async () => {
    const productId = await seedProduct({ status: 'ACTIVE', preSalePrice: '30.00', regularPrice: '50.00' });
    expect(await capturedDeclaredValue(productId)).toBe(100);
  });

  it('declared value uses the pre-sale price while still in pre-sale', async () => {
    const productId = await seedProduct({ status: 'PRE_SALE', preSalePrice: '30.00', regularPrice: '50.00' });
    expect(await capturedDeclaredValue(productId)).toBe(60);
  });
});
