import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { db } from '@/prisma/db';
import { AuthService } from '@/services/auth.service';
import { hashPassword } from '@/lib/auth/password';
import { PATCH as packagePATCH } from '@/app/api/admin/shipments/[id]/packages/[packageId]/route';
import { POST as confirmPackagingPOST } from '@/app/api/admin/shipments/[id]/confirm-packaging/route';
import { testCategoryId } from './fixtures/category';

const PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';

async function adminToken(): Promise<string> {
  const email = `admin-packreview-${crypto.randomUUID()}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'Packaging Review Admin',
    passwordHash: await hashPassword(PASSWORD),
    role: 'ADMIN',
    updatedAt: new Date(),
  });
  await AuthService.requestAdminMFA(email, PASSWORD, '127.0.0.1');
  const { accessToken } = await AuthService.verifyAdminMFA(email, PASSWORD, MFA_CODE, '127.0.0.1');
  return accessToken;
}

async function seedProduct(weightGrams = 300): Promise<string> {
  const productId = crypto.randomUUID();
  await db.orm.public.Product.create({
    id: productId,
    slug: `slug-${productId}`,
    categoryId: await testCategoryId('oleos'),
    tarotCard: 'A Estrela',
    name: 'Óleo Essencial',
    description: 'Um blend ritualístico.',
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
    weightGrams,
    heightMm: 100,
    widthMm: 50,
    lengthMm: 50,
    price: '50.00',
    stock: 10,
    updatedAt: new Date(),
  });
  return productId;
}

async function seedPackagingOption(overrides: Record<string, unknown> = {}): Promise<string> {
  const id = crypto.randomUUID();
  await db.orm.public.PackagingOption.create({
    id,
    name: 'Caixa M',
    innerHeightMm: 150,
    innerWidthMm: 150,
    innerLengthMm: 250,
    maxWeightGrams: 5000,
    emptyWeightGrams: 80,
    isActive: true,
    sortOrder: 0,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  });
  return id;
}

/** A `DRAFT` shipment with one `ShipmentPackage`, ready for packaging review. */
async function seedShipmentWithPackage(
  shipmentOverrides: Record<string, unknown> = {},
): Promise<{ orderId: string; shipmentId: string; packageId: string; productId: string }> {
  const userId = crypto.randomUUID();
  await db.orm.public.User.create({
    id: userId,
    email: `buyer-packreview-${crypto.randomUUID()}@test.com`,
    name: 'Cliente Teste',
    role: 'CUSTOMER',
    updatedAt: new Date(),
  });

  const productId = await seedProduct();

  const orderId = crypto.randomUUID();
  await db.orm.public.Order.create({
    id: orderId,
    userId,
    status: 'PAYMENT_APPROVED',
    subtotal: '100.00',
    shipping: '15.00',
    discount: '0.00',
    total: '115.00',
    updatedAt: new Date(),
  });

  await db.orm.public.OrderItem.create({
    id: crypto.randomUUID(),
    orderId,
    productId,
    quantity: 2,
    price: '50.00',
  });

  const shipmentId = crypto.randomUUID();
  await db.orm.public.Shipment.create({
    id: shipmentId,
    orderId,
    sequence: 1,
    type: 'ORIGINAL',
    status: 'DRAFT',
    toName: 'Maria Silva',
    toCep: '20040020',
    toStreet: 'Rua B',
    toNumber: '10',
    toDistrict: 'Centro',
    toCity: 'Rio de Janeiro',
    toState: 'RJ',
    createdAt: new Date(),
    updatedAt: new Date(),
    ...shipmentOverrides,
  });

  const packageId = crypto.randomUUID();
  await db.orm.public.ShipmentPackage.create({
    id: packageId,
    shipmentId,
    sequence: 1,
    weightGrams: 500,
    heightMm: 100,
    widthMm: 100,
    lengthMm: 100,
    contentsJson: [{ productId, quantity: 2 }],
    createdAt: new Date(),
  });

  return { orderId, shipmentId, packageId, productId };
}

function patchPackage(token: string | null, shipmentId: string, packageId: string, body: unknown) {
  return Promise.resolve(
    packagePATCH(
      new NextRequest(`http://localhost/api/admin/shipments/${shipmentId}/packages/${packageId}`, {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          ...(token ? { cookie: `adminAccessToken=${token}` } : {}),
        },
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ id: shipmentId, packageId }) },
    ),
  );
}

function confirmPackaging(token: string | null, shipmentId: string) {
  return Promise.resolve(
    confirmPackagingPOST(
      new NextRequest(`http://localhost/api/admin/shipments/${shipmentId}/confirm-packaging`, {
        method: 'POST',
        headers: token ? { cookie: `adminAccessToken=${token}` } : {},
      }),
      { params: Promise.resolve({ id: shipmentId }) },
    ),
  );
}

describe('PATCH /api/admin/shipments/[id]/packages/[packageId] (DB integration)', () => {
  it('rejects a request with no admin token', async () => {
    const { shipmentId, packageId } = await seedShipmentWithPackage();
    const res = await patchPackage(null, shipmentId, packageId, { packagingOptionId: crypto.randomUUID() });
    expect(res.status).toBe(401);
  });

  it('reassigns the package to a different catalog box, pulling its dims/weight', async () => {
    const token = await adminToken();
    const { shipmentId, packageId } = await seedShipmentWithPackage();
    const packagingOptionId = await seedPackagingOption();

    const res = await patchPackage(token, shipmentId, packageId, { packagingOptionId });
    if (res.status !== 200) console.log(await res.text());
    expect(res.status).toBe(200);

    const pkg = await db.orm.public.ShipmentPackage.where({ id: packageId }).first();
    expect(pkg?.packagingOptionId).toBe(packagingOptionId);
    // Box inner dims [150,150,250]mm sorted desc -> length 250, width 150, height 150.
    expect(pkg?.lengthMm).toBe(250);
    expect(pkg?.widthMm).toBe(150);
    expect(pkg?.heightMm).toBe(150);
    // 2x 300g product + 80g empty box = 680g.
    expect(pkg?.weightGrams).toBe(680);
  });

  it('accepts a manual weight/dims override, clearing packagingOptionId', async () => {
    const token = await adminToken();
    const packagingOptionId = await seedPackagingOption();
    const { shipmentId, packageId } = await seedShipmentWithPackage();
    await patchPackage(token, shipmentId, packageId, { packagingOptionId });

    const res = await patchPackage(token, shipmentId, packageId, {
      weightGrams: 900,
      heightMm: 120,
      widthMm: 120,
      lengthMm: 200,
    });
    expect(res.status).toBe(200);

    const pkg = await db.orm.public.ShipmentPackage.where({ id: packageId }).first();
    expect(pkg?.packagingOptionId).toBeNull();
    expect(pkg?.weightGrams).toBe(900);
    expect(pkg?.heightMm).toBe(120);
    expect(pkg?.widthMm).toBe(120);
    expect(pkg?.lengthMm).toBe(200);
  });

  it('refuses to change a package whose label was already sent to SuperFrete', async () => {
    const token = await adminToken();
    const { shipmentId, packageId } = await seedShipmentWithPackage({ superfreteOrderId: 'sf-linked', packagingConfirmedAt: new Date() });

    const res = await patchPackage(token, shipmentId, packageId, { weightGrams: 900, heightMm: 120, widthMm: 120, lengthMm: 200 });

    expect(res.status).toBe(409);
    expect((await db.orm.public.ShipmentPackage.where({ id: packageId }).first())?.weightGrams).toBe(500);
    expect((await db.orm.public.Shipment.where({ id: shipmentId }).first())?.packagingConfirmedAt).toBeTruthy();
  });

  it('refuses to change a package of a shipment that is no longer open, even with no label of its own', async () => {
    const token = await adminToken();
    const { shipmentId, packageId } = await seedShipmentWithPackage({ status: 'LABEL_PURCHASED', packagingConfirmedAt: new Date() });

    const res = await patchPackage(token, shipmentId, packageId, { weightGrams: 900, heightMm: 120, widthMm: 120, lengthMm: 200 });

    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/embalagem/i);
    expect((await db.orm.public.ShipmentPackage.where({ id: packageId }).first())?.weightGrams).toBe(500);
    expect((await db.orm.public.Shipment.where({ id: shipmentId }).first())?.packagingConfirmedAt).toBeTruthy();
  });

  it('answers 404 for a package that does not belong to the shipment, changing nothing', async () => {
    const token = await adminToken();
    const { packageId } = await seedShipmentWithPackage();
    const other = await seedShipmentWithPackage({ packagingConfirmedAt: new Date() });

    const res = await patchPackage(token, other.shipmentId, packageId, { weightGrams: 900, heightMm: 120, widthMm: 120, lengthMm: 200 });

    expect(res.status).toBe(404);
    expect((await db.orm.public.ShipmentPackage.where({ id: packageId }).first())?.weightGrams).toBe(500);
    expect((await db.orm.public.Shipment.where({ id: other.shipmentId }).first())?.packagingConfirmedAt).toBeTruthy();
  });

  it('clears packagingConfirmedAt on the parent shipment when an already-confirmed package is edited', async () => {
    const token = await adminToken();
    const { shipmentId, packageId } = await seedShipmentWithPackage({
      packagingConfirmedAt: new Date(),
      packagingConfirmedByUserId: 'someone',
    });

    const res = await patchPackage(token, shipmentId, packageId, {
      weightGrams: 900,
      heightMm: 120,
      widthMm: 120,
      lengthMm: 200,
    });
    expect(res.status).toBe(200);

    const shipment = await db.orm.public.Shipment.where({ id: shipmentId }).first();
    expect(shipment?.packagingConfirmedAt).toBeNull();
    expect(shipment?.packagingConfirmedByUserId).toBeNull();
  });
});

describe('POST /api/admin/shipments/[id]/confirm-packaging (DB integration)', () => {
  it('rejects a request with no admin token', async () => {
    const { shipmentId } = await seedShipmentWithPackage();
    const res = await confirmPackaging(null, shipmentId);
    expect(res.status).toBe(401);
  });

  it('refuses a shipment whose label was already sent to SuperFrete', async () => {
    const token = await adminToken();
    const { shipmentId } = await seedShipmentWithPackage({ superfreteOrderId: 'sf-linked' });

    expect((await confirmPackaging(token, shipmentId)).status).toBe(409);
    expect((await db.orm.public.Shipment.where({ id: shipmentId }).first())?.packagingConfirmedAt).toBeNull();
  });

  it('refuses a shipment that is no longer open, even with no label of its own', async () => {
    const token = await adminToken();
    const { shipmentId } = await seedShipmentWithPackage({ status: 'LABEL_PURCHASED' });

    const res = await confirmPackaging(token, shipmentId);

    expect(res.status).toBe(409);
    expect((await db.orm.public.Shipment.where({ id: shipmentId }).first())?.packagingConfirmedAt).toBeNull();
  });

  it('answers 404 for a shipment that does not exist', async () => {
    const token = await adminToken();
    expect((await confirmPackaging(token, crypto.randomUUID())).status).toBe(404);
  });

  it('sets packagingConfirmedAt and packagingConfirmedByUserId', async () => {
    const token = await adminToken();
    const { shipmentId } = await seedShipmentWithPackage();

    const res = await confirmPackaging(token, shipmentId);
    if (res.status !== 200) console.log(await res.text());
    expect(res.status).toBe(200);

    const shipment = await db.orm.public.Shipment.where({ id: shipmentId }).first();
    expect(shipment?.packagingConfirmedAt).toBeTruthy();
    expect(shipment?.packagingConfirmedByUserId).toBeTruthy();
  });
});
