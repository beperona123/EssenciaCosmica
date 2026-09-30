import { APP_TIERS } from '../../src/lib/env';

/**
 * Manual seed commands run only in the dev and test tiers (`environment-tiers`
 * "Manual seed refused in production"). Exits before anything connects to the
 * database, so a mis-pointed `DATABASE_URL` can never be touched.
 */
export function assertSeedableTier(command: string): 'dev' | 'test' {
  const tier = process.env.APP_ENV;
  if (tier === 'dev' || tier === 'test') return tier;
  console.error(
    `[${command}] recusado: APP_ENV=${tier || '(ausente)'}. Seeds só rodam com APP_ENV=dev ou APP_ENV=test ` +
      `(valores aceitos: ${APP_TIERS.join(', ')}).`,
  );
  process.exit(1);
}
