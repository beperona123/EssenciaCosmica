// Integration tests never send real email. Mapped in place of
// src/services/email.service.ts via jest.integration.config.ts moduleNameMapper.

import { ExternalServiceError } from '@/lib/errors';
import type { OtpPurpose } from '@/services/email/otpCopy';

// The ESM integration config doesn't inject `jest` as an ambient global (see
// orders-pix.integration.ts), so per-case failure simulation is done via a
// plain mutable flag + setter instead of a jest mock override.
let failNextOTPSend = false;

export function __setFailNextOTPSend(shouldFail: boolean): void {
  failNextOTPSend = shouldFail;
}

export async function sendOTPEmail(_email: string, _code: string, _purpose: OtpPurpose): Promise<void> {
  if (failNextOTPSend) {
    failNextOTPSend = false;
    throw new ExternalServiceError('Failed to send OTP email');
  }
}

export async function sendGoogleAccountNoticeEmail(_email: string): Promise<void> {}

export async function sendExistingAccountNoticeEmail(_email: string): Promise<void> {}
