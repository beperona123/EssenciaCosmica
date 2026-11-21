import { InfrastructureError } from './errors';

export const MIN_STAGING_ADMIN_PASSWORD_LENGTH = 16;

/** The password the bootstrap used to fall back to; it lives in the repository history, so it is public. */
const RETIRED_BUILT_IN_PASSWORD = 'stagingadmin123!';

/**
 * The staging bootstrap never invents an admin password: it must come from `STAGING_ADMIN_PASSWORD`
 * (Railway variable or a per-run generated value), long enough, and not the retired built-in one.
 */
export function requireStagingAdminPassword(value: string | undefined): string {
  const password = value?.trim() ?? '';
  if (password === '') {
    throw new InfrastructureError('STAGING_ADMIN_PASSWORD: obrigatório para criar o admin de staging (mínimo 16 caracteres)');
  }
  if (password.length < MIN_STAGING_ADMIN_PASSWORD_LENGTH) {
    throw new InfrastructureError(
      `STAGING_ADMIN_PASSWORD: precisa ter ao menos ${MIN_STAGING_ADMIN_PASSWORD_LENGTH} caracteres`,
    );
  }
  if (password.toLowerCase() === RETIRED_BUILT_IN_PASSWORD) {
    throw new InfrastructureError('STAGING_ADMIN_PASSWORD: a senha embutida antiga não é aceita, gere uma aleatória');
  }
  return password;
}
