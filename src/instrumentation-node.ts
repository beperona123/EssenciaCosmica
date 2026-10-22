import { parseEnv } from '@/lib/env';
import { logError } from '@/lib/log';

function stop(message: string): void {
  logError('environment-tiers', message);
  process.exit(1);
}

/**
 * Validates the tier's configuration — a misconfigured tier stops the server
 * here instead of at the first provider call — then, in `dev` only, ensures
 * the demo data exists (idempotent; `environment-tiers` D6). Staging and
 * production never seed.
 */
export async function registerNode(): Promise<void> {
  let tier: string;
  try {
    tier = parseEnv().APP_ENV;
  } catch (error) {
    stop((error as Error).message);
    return;
  }

  if (tier !== 'dev') return;
  try {
    const { seedDevData } = await import('@/prisma/seed/devSeed');
    const created = await seedDevData();
    const total = Object.values(created).reduce((sum, n) => sum + n, 0);
    if (total > 0) logError('environment-tiers', `dev seed: ${JSON.stringify(created)}`);
  } catch (error) {
    stop(`Falha ao garantir os dados de demonstração do dev: ${(error as Error).message}`);
  }
}
