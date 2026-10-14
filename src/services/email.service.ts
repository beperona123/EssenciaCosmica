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
      validityMinutes: String(OTP_TTL_SECONDS / 60),
      code,
    },
  });
}

export async function sendGoogleAccountNoticeEmail(email: string): Promise<void> {
  const contentHtml = `
    <p>Saudações.</p>
    <p>Nossos oráculos revelam que sua jornada na Essência Cósmica foi iniciada através dos portais do Google.</p>
    <p>Para continuar sua exploração e acessar sua conta, por favor, retorne ao portal e <strong>escolha a opção de entrar com o Google</strong>.</p>
  `;
  await sendTransactionalEmail({
    to: email,
    subject: 'Você já tem conta — entre com o Google',
    template: 'generic',
    vars: {
      title: 'Acesso à Conta',
      previewText: 'Sua conta já existe e está vinculada ao login com Google.',
      content: contentHtml,
    },
    raw: ['content'],
  });
}

export async function sendExistingAccountNoticeEmail(email: string): Promise<void> {
  const contentHtml = `
    <p>Saudações.</p>
    <p>Identificamos uma tentativa de cadastro com este endereço de e-mail, mas você já possui uma conta ativa na Essência Cósmica.</p>
    <p>Caso tenha esquecido sua senha, você pode solicitar a redefinição de senha na página de login.</p>
    <p>Caso não tenha sido você, ignore esta mensagem ou entre em contato com nosso suporte.</p>
  `;
  await sendTransactionalEmail({
    to: email,
    subject: 'Tentativa de cadastro - Conta existente',
    template: 'generic',
    vars: {
      title: 'Conta Já Cadastrada',
      previewText: 'Este e-mail já possui uma conta ativa na Essência Cósmica.',
      content: contentHtml,
    },
    raw: ['content'],
  });
}
