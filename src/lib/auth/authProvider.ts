export const AUTH_PROVIDERS = ['LOCAL', 'GOOGLE'] as const;

export type AuthProvider = (typeof AUTH_PROVIDERS)[number];

export function authProviderOf(value: unknown): AuthProvider | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toUpperCase();
  if (normalized === 'LOCAL') return 'LOCAL';
  if (normalized === 'GOOGLE') return 'GOOGLE';
  return null;
}
