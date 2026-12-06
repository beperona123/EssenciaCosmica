/**
 * Which files the e2e Playwright config collects — shared with
 * `.github/scripts/playwright-collection.spec.ts`, which can't import
 * playwright.config.ts under Jest (it uses `import.meta`).
 */
export const E2E_TEST_DIR = './tests';
export const E2E_TEST_MATCH = /.*\.(spec|e2e)\.ts/;
// The staging journey has its own config (playwright.journey.config.ts), and
// tests/journey/support/*.spec.ts are Jest unit specs: loading them here
// aborts the whole run with "describe is not defined". Same for tests/support/*.spec.ts, the pure
// helpers shared by the journey and the e2e specs (tests/support/imageAssertions.ts).
export const E2E_TEST_IGNORE = ['**/journey/**', '**/support/**'];
// Specs that write state every other spec reads: the StoreConfig singleton (admin-config, and the
// specs that PATCH /api/admin/config), the ShippingRule rows (admin-shipping) and the global launch
// flag (admin-launch, which un-launches the store and sends every storefront spec browsing from a
// fake x-forwarded-for to /em-breve). "Serial" mode only protects within one file, so they run in
// their own `workers: 1` project after the parallel one. `.github/scripts/e2e-global-state.spec.ts`
// fails when a spec touches that state without being listed here.
export const E2E_GLOBAL_STATE_SPECS: string[] = [
  'admin-config.e2e.ts',
  'admin-launch.e2e.ts',
  'admin-shipping.e2e.ts',
  'manual-fulfilment.e2e.ts',
  'nfe-emission.e2e.ts',
  'shipment-dispatch.e2e.ts',
  'shipment-packaging-review.e2e.ts',
  'shipment-tracking.e2e.ts',
];
export const E2E_GLOBAL_STATE_TEST_MATCH = E2E_GLOBAL_STATE_SPECS.map((file) => `**/${file}`);
