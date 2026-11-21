import { InfrastructureError } from './errors';
import { MIN_STAGING_ADMIN_PASSWORD_LENGTH, requireStagingAdminPassword } from './stagingAdminPassword';

describe('requireStagingAdminPassword (fix-env-secret-hardening)', () => {
  it.each([undefined, '', '   '])('refuses an unset password (%j), naming the setting', (value) => {
    expect(() => requireStagingAdminPassword(value)).toThrow(InfrastructureError);
    expect(() => requireStagingAdminPassword(value)).toThrow(/STAGING_ADMIN_PASSWORD/);
  });

  it('refuses a password shorter than the minimum', () => {
    const short = 'a'.repeat(MIN_STAGING_ADMIN_PASSWORD_LENGTH - 1);
    expect(() => requireStagingAdminPassword(short)).toThrow(/STAGING_ADMIN_PASSWORD/);
  });

  it('refuses the string that used to be the built-in fallback', () => {
    expect(() => requireStagingAdminPassword('StagingAdmin123!')).toThrow(/STAGING_ADMIN_PASSWORD/);
  });

  it('returns a password of the minimum length untouched', () => {
    const ok = 'q8Vn2LkP0sTz7YwR';
    expect(ok).toHaveLength(MIN_STAGING_ADMIN_PASSWORD_LENGTH);
    expect(requireStagingAdminPassword(ok)).toBe(ok);
  });
});
