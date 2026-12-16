// Tier operacional da aplicação, distinto de NODE_ENV porque next build força NODE_ENV=production também em staging
export const APP_TIERS = ['dev', 'test', 'staging', 'production'] as const;
export type AppTier = (typeof APP_TIERS)[number];
