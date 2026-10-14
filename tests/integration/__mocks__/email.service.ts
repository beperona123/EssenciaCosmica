// Integration tests never send real email. Mapped in place of
// src/services/email.service.ts via jest.integration.config.ts moduleNameMapper.

import { ExternalServiceError } from '@/lib/errors';
import type { OtpPurpose } from '@/services/email/otpCopy';

// The ESM integration config doesn't inject `jest` as an ambient global (see
// orders-pix.integration.ts), so per-case failure simulation is done via a
// plain mutable flag + setter instead of a jest mock override. The flag fails
// the next send of any kind — the OTP code or an account notice.
let failNextSend = false;

export function __setFailNextEmailSend(shouldFail: boolean): void {
  failNextSend = shouldFail;
}

function failIfArmed(subject: string): void {
  if (failNextSend) {
    failNextSend = false;
    throw new ExternalServiceError(`Failed to send email: ${subject}`);
  }
}

export async function sendOTPEmail(_email: string, _code: string, _purpose: OtpPurpose): Promise<void> {
  failIfArmed('Seu código de verificação');
}

export async function sendGoogleAccountNoticeEmail(_email: string): Promise<void> {
  failIfArmed('Tentativa de cadastro - Conta Google');
}

export async function sendExistingAccountNoticeEmail(_email: string): Promise<void> {
  failIfArmed('Tentativa de cadastro - Conta existente');
}
