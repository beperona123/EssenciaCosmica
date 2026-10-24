// Integration tests never send real email. Mapped in place of
// src/services/email.service.ts via jest.integration.config.ts moduleNameMapper.

import { ExternalServiceError } from '@/lib/errors';
import type { OtpPurpose } from '@/services/email/otpCopy';

// The ESM integration config doesn't inject `jest` as an ambient global (see
// orders-pix.integration.ts), so per-case failure simulation is done via a
// plain mutable flag + setter instead of a jest mock override. The flag fails
// the next send of any kind — the OTP code or an account notice.
let failNextSend: boolean | Error = false;

export function __setFailNextEmailSend(shouldFail: boolean | Error): void {
  failNextSend = shouldFail;
}

// Every send is recorded so a test can assert who was (and was not) emailed.
export type SentEmail = {
  kind:
    | 'otp'
    | 'google-notice'
    | 'existing-account-notice'
    | 'email-changed-notice'
    | 'password-account-google-attempt-notice'
    | 'admin-storefront-attempt-alert';
  to: string;
  detail?: string;
};
const sentEmails: SentEmail[] = [];

export function __sentEmails(): readonly SentEmail[] {
  return sentEmails;
}

export function __clearSentEmails(): void {
  sentEmails.length = 0;
}

function failIfArmed(subject: string): void {
  if (failNextSend) {
    const toThrow =
      typeof failNextSend === 'object' && failNextSend !== null
        ? failNextSend
        : new ExternalServiceError(`Failed to send email: ${subject}`);
    failNextSend = false;
    throw toThrow;
  }
}

export async function sendOTPEmail(email: string, _code: string, purpose: OtpPurpose): Promise<void> {
  failIfArmed('Seu código de verificação');
  sentEmails.push({ kind: 'otp', to: email, detail: purpose });
}

export async function sendGoogleAccountNoticeEmail(email: string): Promise<void> {
  failIfArmed('Tentativa de cadastro - Conta Google');
  sentEmails.push({ kind: 'google-notice', to: email });
}

export async function sendPasswordAccountGoogleAttemptNoticeEmail(email: string): Promise<void> {
  failIfArmed('Tentativa de entrada com Google em conta com senha');
  sentEmails.push({ kind: 'password-account-google-attempt-notice', to: email });
}

export async function sendAdminStorefrontAttemptAlertEmail(
  email: string,
  method: string,
  _attemptedAt?: Date,
): Promise<void> {
  failIfArmed('Tentativa de entrada na loja com o e-mail de administrador');
  sentEmails.push({ kind: 'admin-storefront-attempt-alert', to: email, detail: method });
}

export async function sendExistingAccountNoticeEmail(email: string): Promise<void> {
  failIfArmed('Tentativa de cadastro - Conta existente');
  sentEmails.push({ kind: 'existing-account-notice', to: email });
}

export async function sendEmailChangedNoticeEmail(previousEmail: string, newEmail: string): Promise<void> {
  failIfArmed('O e-mail da sua conta foi alterado');
  sentEmails.push({ kind: 'email-changed-notice', to: previousEmail, detail: newEmail });
}
