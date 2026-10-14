import { isMockEnabled } from '@/lib/env';
import { ValidationError } from '@/lib/errors';
import { OTP_COPY, type OtpPurpose } from './email/otpCopy';
import { sendTransactionalEmail } from './email/sendTransactionalEmail';
import type { BrevoSendResult } from './email/brevoSender';
import { OTP_TTL_SECONDS } from './otpConfig';

export type { OtpPurpose } from './email/otpCopy';
export type { BrevoSendResult } from './email/brevoSender';

export async function sendOTPEmail(email: string, code: string, purpose: OtpPurpose): Promise<BrevoSendResult | null> {
  if (!/^\d{6}$/.test(code)) {
    throw new ValidationError('OTP code must be exactly 6 digits');
  }
  // Kept as its own early mock bypass (rather than relying solely on
  // sendTransactionalEmail's) so the actual OTP code still shows up in the console.
  if (isMockEnabled('MOCK_OTP')) {
    console.warn(`[MOCK] OTP for ${email} is ${code}`);
    return null;
  }

  const copy = OTP_COPY[purpose];
  return sendTransactionalEmail({
    to: email,
    subject: copy.subject,
    template: 'otp',
    vars: {
      title: copy.title,
      previewText: copy.previewText,
      introText: copy.introText,
      securityText: copy.securityText,
      validityMinutes: String(OTP_TTL_SECONDS / 60),
      code,
    },
  });
}

export async function sendGoogleAccountNoticeEmail(email: string): Promise<void> {
  const contentHtml = `
    <p>Feliz encontro.</p>
    <p>Este e-mail já tem uma conta na Essência Cósmica, criada com o login do Google.</p>
    <p>Para entrar, volte à página de login e escolha <strong>Entrar com o Google</strong>.</p>
  `;
  await sendTransactionalEmail({
    to: email,
    subject: 'Sua conta usa o login com o Google ✨',
    template: 'generic',
    vars: {
      title: 'Entre com o Google',
      previewText: 'Sua conta já existe e está vinculada ao login com o Google.',
      content: contentHtml,
    },
    raw: ['content'],
  });
}

export async function sendExistingAccountNoticeEmail(email: string): Promise<void> {
  const contentHtml = `
    <p>Alguém tentou criar uma conta na Essência Cósmica com este e-mail, mas ele já tem uma conta ativa.</p>
    <p>Esqueceu a senha? Você pode redefini-la na página de login.</p>
    <p>Se não foi você, pode ignorar este e-mail. Nada muda na sua conta.</p>
  `;
  await sendTransactionalEmail({
    to: email,
    subject: 'Já existe uma conta com este e-mail',
    template: 'generic',
    vars: {
      title: 'Conta já cadastrada',
      previewText: 'Este e-mail já tem uma conta ativa na Essência Cósmica.',
      content: contentHtml,
    },
    raw: ['content'],
  });
}
