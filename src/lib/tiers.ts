/**
 * The application's environment tier (`environment-tiers`). The single source
 * of truth for which provider endpoints are called, whether mocks and
 * development shortcuts are allowed, and when demo data is seeded. Distinct
 * from `NODE_ENV`, which only means "build mode": `next build` forces
 * `production` on staging too (design D1).
 */
export const APP_TIERS = ['dev', 'test', 'staging', 'production'] as const;
export type AppTier = (typeof APP_TIERS)[number];
