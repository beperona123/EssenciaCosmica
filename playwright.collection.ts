/**
 * Which files the e2e Playwright config collects — shared with
 * `.github/scripts/playwright-collection.spec.ts`, which can't import
 * playwright.config.ts under Jest (it uses `import.meta`).
 */
export const E2E_TEST_DIR = './tests';
export const E2E_TEST_MATCH = /.*\.(spec|e2e)\.ts/;
// The staging journey has its own config (playwright.journey.config.ts), and
// tests/journey/support/*.spec.ts are Jest unit specs: loading them here
// aborts the whole run with "describe is not defined".
export const E2E_TEST_IGNORE = ['**/journey/**'];
