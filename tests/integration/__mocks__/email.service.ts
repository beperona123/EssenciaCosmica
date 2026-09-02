// Integration tests never send real email. Mapped in place of
// src/services/email.service.ts via jest.integration.config.ts moduleNameMapper.

export async function sendOTPEmail(_email: string, _code: string): Promise<void> {}

export async function sendGoogleAccountNoticeEmail(_email: string): Promise<void> {}

export async function sendExistingAccountNoticeEmail(_email: string): Promise<void> {}
