import { redis } from '@/lib/redis';
import { db } from '@/prisma/db';
import { installDnsLookupGuard, throwIfDisallowedDnsLookups } from './dnsGuard';
import { clearWorkerRedis } from './workerRedis';

installDnsLookupGuard({
  getCurrentTestName: () => expect.getState().currentTestName,
});

// CEP lookups answer from fixtures (`CepService`), never the real providers:
// any CEP outside the fixture list is "unavailable", so saved addresses only
// need to pass the format checks unless a test uses a fixture CEP on purpose.
process.env.MOCK_CEP_LOOKUP = '1';

// S3 calls use the in-memory mock (`S3Service`), matching `.env.test`'s contract
// that test-tier runs never make a real network call (see `fix-integration-real-s3-call`).
process.env.MOCK_S3 = '1';

// Deterministic test-tier keyring when `.env.test` (CI's `.env.ci` copy included)
// doesn't define one; real staging/production fail closed at boot if unset.
process.env.FISCAL_DOCS_ENCRYPTION_KEYS ??= 'v1:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';

// `jose` is redirected to tests/integration/__mocks__/jose.ts via the config's
// moduleNameMapper (a round-tripping test double).

// The per-test cleanup: every table that the former `TRUNCATE "Session", "Address", "OrderItem",
// "AdminTask", "Order", "Promotion", "User", "StoreConfig", "ShippingRule", "NfeSequence" CASCADE`
// cleared, i.e. those ten plus the tables that reference them. Catalog tables (Category, Product,
// Batch, media, packaging) stay, as before. `DELETE` instead of `TRUNCATE`: on near-empty tables
// TRUNCATE pays ~560 ms per test to swap files, DELETE ~1 ms (test-integration-parallel-isolation
// baseline.md). Children come before the parents they reference with NO ACTION / RESTRICT
// (Order -> User, OrderShippingAddress -> Address, OrderPromotion -> Promotion, Order -> ShippingQuote);
// a new table that blocks this order fails here loudly with a foreign-key error.
// AdminTask's orderId/shipmentId/fiscalDocumentId are plain nullable columns, not FKs (by design, so
// a task can outlive its linked entity), so it is listed on its own.
function cleanupPlan() {
  return db.raw.sql`DO $$ BEGIN
    DELETE FROM "Order";
    DELETE FROM "ShippingQuote";
    DELETE FROM "FiscalDocument";
    DELETE FROM "OrderItem";
    DELETE FROM "OrderPromotion";
    DELETE FROM "OrderShippingAddress";
    DELETE FROM "OrderStatusHistory";
    DELETE FROM "ShipmentEvent";
    DELETE FROM "ShipmentPackage";
    DELETE FROM "Shipment";
    DELETE FROM "PromotionRedemption";
    DELETE FROM "Promotion";
    DELETE FROM "Address";
    DELETE FROM "ConsentLog";
    DELETE FROM "Session";
    DELETE FROM "User";
    DELETE FROM "AdminTask";
    DELETE FROM "StoreConfig";
    DELETE FROM "ShippingRule";
    DELETE FROM "NfeSequence";
    DELETE FROM "PaymentWebhookEvent";
    DELETE FROM "IdempotencyKey";
  END $$`
    .affectedCount()
    .build();
}

beforeEach(async () => {
  // Each Jest worker has its own database (tests/integration/worker-env.ts), so this wipes only
  // this worker's rows. A previous test's fire-and-forget work (e.g. the cancellation email, which
  // still reads the order) can hold row locks while this runs; Postgres then aborts one side with
  // "deadlock detected". That is test-harness noise, so retry a few times instead of failing the
  // next test.
  for (let attempt = 1; ; attempt++) {
    try {
      await db.runtime().execute(cleanupPlan());
      break;
    } catch (err) {
      const cause = (err as { cause?: unknown }).cause;
      const isDeadlock = /deadlock detected/.test(String(err)) || /deadlock detected/.test(String(cause));
      if (!isDeadlock || attempt >= 5) throw err;
      await new Promise((resolve) => setTimeout(resolve, 50 * attempt));
    }
  }

  // OTP keys and rate limits reset; only this worker's key prefix, never FLUSHDB.
  await clearWorkerRedis();
}, 30000);

afterEach(() => {
  throwIfDisallowedDnsLookups();
});

afterAll(async () => {
  throwIfDisallowedDnsLookups();
  await db.close();
  await redis.quit();
});
