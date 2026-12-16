// Incrementar quando /termos ou /privacidade mudar materialmente; persistida em User.termsVersion no cadastro
export const CURRENT_TERMS_VERSION = '1.0';

export function termsAcceptanceRecord(now: Date = new Date()) {
  return { termsAcceptedAt: now, termsVersion: CURRENT_TERMS_VERSION };
}
