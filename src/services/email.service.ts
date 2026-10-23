import { isMockEnabled } from '@/lib/env';
import { ValidationError } from '@/lib/errors';
import { maskEmail } from '@/lib/maskEmail';
import { OTP_COPY, type OtpPurpose } from './email/otpCopy';
import { sendTransactionalEmail } from './email/sendTransactionalEmail';
import { escapeHtml } from './email/renderEmail';
import type { BrevoSendResult } from './email/brevoSender';
import { OTP_TTL_SECONDS } from './otpConfig';
import { logError } from '@/lib/log';

export type { OtpPurpose } from './email/otpCopy';
export type { BrevoSendResult } from './email/brevoSender';

export async function sendOTPEmail(email: string, code: string, purpose: OtpPurpose): Promise<BrevoSendResult | null> {
  if (!/^\d{6}$/.test(code)) {
    throw new ValidationError('OTP code must be exactly 6 digits');
  }
  // Kept as its own early mock bypass (rather than relying solely on
  // sendTransactionalEmail's) so the actual OTP code still shows up in the console.
  if (isMockEnabled('MOCK_OTP')) {
    logError('email.service', `[MOCK] OTP code is ${code}`);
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

export async function sendPasswordAccountGoogleAttemptNoticeEmail(email: string): Promise<void> {
  const contentHtml = `
    <p>Alguém tentou entrar com o Google usando este e-mail.</p>
    <p>Sua conta usa senha: entre com ela ou redefina-a na página de login.</p>
    <p>Se não foi você, pode ignorar este e-mail.</p>
  `;
  await sendTransactionalEmail({
    to: email,
    subject: 'Tentativa de entrada com o Google na sua conta',
    template: 'generic',
    vars: {
      title: 'Sua conta usa senha',
      previewText: 'Alguém tentou entrar com o Google usando este e-mail.',
      content: contentHtml,
    },
    raw: ['content'],
  });
}

export type StorefrontAttemptMethod = 'senha' | 'Google';

/** Security alert to an admin whose email was used on the storefront sign-in. No sign-in link. */
export async function sendAdminStorefrontAttemptAlertEmail(
  email: string,
  method: StorefrontAttemptMethod,
  attemptedAt: Date = new Date(),
): Promise<void> {
  const when = attemptedAt.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  const contentHtml = `
    <p>Alguém tentou entrar na loja com o e-mail da sua conta de administrador (${escapeHtml(method)}, ${escapeHtml(when)}).</p>
    <p>O painel só é acessado por /admin/login.</p>
    <p>Se não foi você, troque sua senha.</p>
  `;
  await sendTransactionalEmail({
    to: email,
    subject: 'Tentativa de entrada na loja com o e-mail de administrador',
    template: 'generic',
    vars: {
      title: 'Alerta de segurança',
      previewText: 'Alguém tentou entrar na loja com o e-mail da sua conta de administrador.',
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

/**
 * Tells the account's previous address that the account e-mail was changed
 * (profile "Change the account e-mail"). The new address is shown masked: this
 * inbox may no longer belong to the account holder.
 */
export async function sendEmailChangedNoticeEmail(previousEmail: string, newEmail: string): Promise<void> {
  const contentHtml = `
    <p>O e-mail da sua conta na Essência Cósmica foi alterado para <strong>${escapeHtml(maskEmail(newEmail))}</strong>.</p>
    <p>A partir de agora, o login e as mensagens da conta usam o novo e-mail. Este endereço não recebe mais avisos sobre ela.</p>
    <p>Se não foi você, fale com a gente o quanto antes pelos canais de atendimento da loja.</p>
  `;
  await sendTransactionalEmail({
    to: previousEmail,
    subject: 'O e-mail da sua conta foi alterado',
    template: 'generic',
    vars: {
      title: 'E-mail alterado',
      previewText: 'O e-mail da sua conta na Essência Cósmica foi trocado.',
      content: contentHtml,
    },
    raw: ['content'],
  });
}
