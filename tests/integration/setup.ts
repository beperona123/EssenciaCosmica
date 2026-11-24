import { redis } from '@/lib/redis';
import { db } from '@/prisma/db';
import { installDnsLookupGuard, throwIfDisallowedDnsLookups } from './dnsGuard';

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

// Deterministic test-tier keyring when `.env.test` (e.g. CI ENV_TEST_FILE)
// doesn't define one; real staging/production fail closed at boot if unset.
process.env.FISCAL_DOCS_ENCRYPTION_KEYS ??= 'v1:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';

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
  // A previous test's fire-and-forget work (e.g. the cancellation email, which
  // still reads the order) can hold row locks while this runs; Postgres then
  // aborts one side with "deadlock detected". That is test-harness noise, so
  // retry the truncate a few times instead of failing the next test.
  for (let attempt = 1; ; attempt++) {
    try {
      await db.runtime().execute(
        db.raw.sql`TRUNCATE TABLE "Session", "Address", "OrderItem", "AdminTask", "Order", "Promotion", "User", "StoreConfig", "ShippingRule", "NfeSequence" CASCADE`
          .affectedCount()
          .build(),
      );
      break;
    } catch (err) {
      const cause = (err as { cause?: unknown }).cause;
      const isDeadlock = /deadlock detected/.test(String(err)) || /deadlock detected/.test(String(cause));
      if (!isDeadlock || attempt >= 5) throw err;
      await new Promise((resolve) => setTimeout(resolve, 50 * attempt));
    }
  }

  // Flush redis so OTP keys and Rate limits are reset
  await redis.flushdb();
}, 30000);

afterEach(() => {
  throwIfDisallowedDnsLookups();
});

afterAll(async () => {
  throwIfDisallowedDnsLookups();
  await db.close();
  await redis.quit();
});
