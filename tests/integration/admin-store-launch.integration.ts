import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { AuthService } from '@/services/auth.service';
import { db } from '@/prisma/db';
import { hashPassword } from '@/lib/auth/password';
import { POST as launchPOST } from '@/app/api/admin/store/launch/route';
import { __resetCacheForTests, update as updateStoreConfig } from '@/services/config/store-config.service';
import { testCategoryId } from './fixtures/category';

const PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';

beforeEach(() => {
  __resetCacheForTests();
});

async function adminToken(): Promise<string> {
  const email = `admin-launch-${crypto.randomUUID()}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'Launch Admin',
    passwordHash: await hashPassword(PASSWORD),
    role: 'ADMIN',
    updatedAt: new Date(),
  });
  await AuthService.requestAdminMFA(email, PASSWORD, '127.0.0.1');
  const { accessToken } = await AuthService.verifyAdminMFA(email, PASSWORD, MFA_CODE, '127.0.0.1');
  return accessToken;
}

function post(token?: string) {
  return Promise.resolve(
    launchPOST(
      new NextRequest('http://localhost/api/admin/store/launch', {
        method: 'POST',
        headers: token ? { cookie: `adminAccessToken=${token}` } : {},
      }),
    ),
  );
}

describe('POST /api/admin/store/launch', () => {
  it('rejects without admin token (401 or 403)', async () => {
    const res = await post();
    expect([401, 403]).toContain(res.status);
  });

  it('rejects with 409 when store readiness criteria are not met', async () => {
    const token = await adminToken();
    // Deactivate all packaging options so packaging check fails
    const activeBoxes = await db.orm.public.PackagingOption.where({ isActive: true }).all();
    for (const box of activeBoxes) {
      await db.orm.public.PackagingOption.where({ id: box.id }).update({ isActive: false });
    }

    const res = await post(token);
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.message || body.error).toBeTruthy();
  });

  it('successfully launches the store when all readiness criteria are met', async () => {
    const token = await adminToken();

    // 1. Configure store
    await updateStoreConfig({
      cnpj: '12345678000195',
      razaoSocial: 'Essência Cósmica Ltda',
      inscricaoEstadual: '123456789',
      logradouro: 'Rua das Flores',
      numero: '123',
      bairro: 'Centro',
      municipio: 'São Paulo',
      cep: '01001000',
      uf: 'SP',
      superFreteFromCep: '01001000',
      superFretePlatformName: 'EssenciaCosmica',
      superFreteContactEmail: 'contato@lojaessenciacosmica.com.br',
      // AD35: readiness requires the store's contact.
      contactEmail: 'contato@lojaessenciacosmica.com.br',
      whatsappUrl: 'https://wa.me/5511999999999',
    });

    // 2. Ensure active category exists
    const catId = await testCategoryId('Geral');

    // 3. Ensure product exists
    const prodId = crypto.randomUUID();
    await db.orm.public.Product.create({
      id: prodId,
      slug: `slug-${prodId}`,
      name: 'Produto Lançamento',
      categoryId: catId,
      tarotCard: 'O Mago',
      description: 'Descrição de lançamento',
      ingredients: 'Ingredientes naturais',
      volume: '15ml',
      netWeight: '15g',
      ritualGuidance: 'Guia do ritual',
      aromaNotesJson: [{ name: 'Sálvia', description: 'Purificação' }],
      ritualPrePhrase: 'Antes',
      ritualPhrase: 'Durante',
      ritualComplementaryText: 'Depois',
      precautions: 'Cuidado',
      compositionInci: 'Salvia officinalis',
      price: 50,
      stock: 10,
      ncm: '33029019',
      cfop: '5102',
      originCode: 0,
      updatedAt: new Date(),
    });
    // product-media-required-to-sell: on sale, with complete media.
    const mediaRows: Array<['CATALOG_PHOTO' | 'CATALOG_GIF' | 'CAROUSEL_PHOTO', number]> = [
      ['CATALOG_PHOTO', 0],
      ['CATALOG_GIF', 0],
      ...Array.from({ length: 6 }, (_, i): ['CAROUSEL_PHOTO', number] => ['CAROUSEL_PHOTO', i]),
    ];
    for (const [mediaType, displayOrder] of mediaRows) {
      await db.orm.public.ProductMedia.create({ id: crypto.randomUUID(), productId: prodId, url: '/images/tile_bottom.webp', mediaType, displayOrder });
    }
    await db.orm.public.Batch.create({
      id: crypto.randomUUID(),
      productId: prodId,
      totalQuantity: 10,
      availableQuantity: 10,
      preSalePrice: null,
      regularPrice: '50.00',
      status: 'ACTIVE',
    });

    // 4. Ensure active, non-placeholder packaging exists
    await db.orm.public.PackagingOption.create({
      id: crypto.randomUUID(),
      name: 'Caixa Padrão Envio',
      innerHeightMm: 100,
      innerWidthMm: 150,
      innerLengthMm: 200,
      maxWeightGrams: 5000,
      emptyWeightGrams: 100,
      isActive: true,
      isPlaceholder: false,
      updatedAt: new Date(),
    });

    const res = await post(token);
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.data.isLaunched).toBe(true);
    expect(body.data.launchedAt).toBeTruthy();

    const stored = await db.orm.public.StoreConfig.first({ id: 'store' });
    expect(stored?.isLaunched).toBe(true);
    expect(stored?.launchedAt).toBeTruthy();
  });
});
