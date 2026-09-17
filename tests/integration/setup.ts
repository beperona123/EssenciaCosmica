import { prisma, pool } from '@/lib/prisma';
import { redis } from '@/lib/redis';
import { db } from '@/prisma/db';

// `jose` is redirected to tests/integration/__mocks__/jose.ts via the config's
// moduleNameMapper (a round-tripping test double).

beforeEach(async () => {
  // Cleans all tables for total isolation between tests.
  // OrderPromotion / PromotionRedemption / Shipment / ShipmentPackage /
  // FiscalDocument are FK-cascaded from Order (or from Shipment, in turn
  // cascaded from Order), so truncating Order with CASCADE clears them too.
  // AdminTask is the one exception — its orderId/shipmentId/fiscalDocumentId
  // are plain nullable columns, not FKs (by design, so a task can outlive
  // its linked entity), so it never cascades and must be truncated directly.
  const tables = ['Session', 'Address', 'OrderItem', 'AdminTask', 'Order', 'Promotion', 'User', 'StoreConfig', 'ShippingRule'];
  for (const table of tables) {
    await prisma.$executeRawUnsafe(`TRUNCATE TABLE "${table}" CASCADE;`);
  }

  // Flush redis so OTP keys and Rate limits are reset
  await redis.flushdb();
});

afterAll(async () => {
  await prisma.$disconnect();
  await pool.end();
  await db.close();
  await redis.quit();
});
