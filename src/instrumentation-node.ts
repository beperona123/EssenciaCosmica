import { isOfflineDemoEnabled, listActiveMocks, parseEnv } from '@/lib/env';
import { logError, logWarn } from '@/lib/log';

function stop(message: string): void {
  logError('environment-tiers', message);
  process.exit(1);
}

/**
 * Starts the error tracker in the tiers that report (`error-monitoring`). The
 * SDK is loaded only there, so dev and test never pay for it. A failure here is
 * logged and never stops the boot: monitoring is not worth an outage.
 */
async function startMonitoring(): Promise<void> {
  try {
    const { initServerMonitoring } = await import('../sentry.server.config');
    initServerMonitoring();
  } catch (error) {
    // The message of an SDK failure can quote the DSN, so only the class is logged.
    const name = error instanceof Error ? error.name : 'Error';
    logError('error-monitoring', `O monitoramento de erros não iniciou (${name}); o servidor segue sem ele.`);
  }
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

  if (tier === 'staging' || tier === 'production') await startMonitoring();

  if (tier !== 'dev') return;
  if (isOfflineDemoEnabled()) {
    const mocks = listActiveMocks();
    const list = mocks.length > 0 ? mocks.join(', ') : '(nenhum MOCK_* ativo)';
    logWarn('environment-tiers', `[OFFLINE_DEMO=1] Modo demonstração offline ativo — mocks habilitados: ${list}`);
  }
  try {
    const { seedDevData } = await import('@/prisma/seed/devSeed');
    const created = await seedDevData();
    const total = Object.values(created).reduce((sum, n) => sum + n, 0);
    if (total > 0) logError('environment-tiers', `dev seed: ${JSON.stringify(created)}`);
  } catch (error) {
    stop(`Falha ao garantir os dados de demonstração do dev: ${(error as Error).message}`);
  }
}
