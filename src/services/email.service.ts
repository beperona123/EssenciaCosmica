import { LAYOUT_OTP_HTML } from './email/templates/compiled/layout-otp.template';
import { isMockEnabled } from '@/lib/env';
import { LAYOUT_GENERIC_HTML } from './email/templates/compiled/layout-generic.template';
import { renderTemplate } from './email/renderEmail';
import { buildOtpDigitVars } from './email/otpDigits';
import { OTP_COPY, type OtpPurpose } from './email/otpCopy';
import { sendBrevoEmail, type BrevoSendResult } from './email/brevoSender';
import { OTP_TTL_SECONDS } from './otpConfig';

export type { OtpPurpose } from './email/otpCopy';
export type { BrevoSendResult } from './email/brevoSender';

function baseUrl(): string {
  return process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
}

export async function sendOTPEmail(email: string, code: string, purpose: OtpPurpose): Promise<BrevoSendResult | null> {
  // Kept as its own early dev-mode bypass (rather than relying solely on sendBrevoEmail's)
  // so the actual OTP code still shows up in the console for local dev/testing without
  // Brevo configured — sendBrevoEmail's own bypass message doesn't have access to it.
  const apiKey = isMockEnabled('MOCK_OTP') ? undefined : process.env.BREVO_API_KEY;
  if (!apiKey) {
    console.warn(`[DEV MODE] OTP for ${email} is ${code}`);
    return null;
  }

  const copy = OTP_COPY[purpose];
  const htmlContent = renderTemplate(LAYOUT_OTP_HTML, {
    baseUrl: baseUrl(),
    cardSize: 'tall',
    title: copy.title,
    previewText: copy.previewText,
    introText: copy.introText,
    validityMinutes: String(OTP_TTL_SECONDS / 60),
    ...buildOtpDigitVars(code),
  });

  return sendBrevoEmail({ to: email, subject: copy.subject, htmlContent });
}

export async function sendGoogleAccountNoticeEmail(email: string): Promise<void> {
  const contentHtml = `
    <p>Saudações.</p>
    <p>Nossos oráculos revelam que sua jornada na Essência Cósmica foi iniciada através dos portais do Google.</p>
    <p>Para continuar sua exploração e acessar sua conta, por favor, retorne ao portal e <strong>escolha a opção de entrar com o Google</strong>.</p>
  `;
  const htmlContent = renderTemplate(
    LAYOUT_GENERIC_HTML,
    {
      baseUrl: baseUrl(),
      cardSize: 'medium',
      title: 'Acesso à Conta',
      previewText: 'Sua conta já existe e está vinculada ao login com Google.',
      content: contentHtml,
    },
    { raw: ['content'] },
  );

  await sendBrevoEmail({ to: email, subject: 'Você já tem conta — entre com o Google', htmlContent });
}

export async function sendExistingAccountNoticeEmail(email: string): Promise<void> {
  const contentHtml = `
    <p>Saudações.</p>
    <p>Identificamos uma tentativa de cadastro com este endereço de e-mail, mas você já possui uma conta ativa na Essência Cósmica.</p>
    <p>Caso tenha esquecido sua senha, você pode solicitar a redefinição de senha na página de login.</p>
    <p>Caso não tenha sido você, ignore esta mensagem ou entre em contato com nosso suporte.</p>
  `;
  const htmlContent = renderTemplate(
    LAYOUT_GENERIC_HTML,
    {
      baseUrl: baseUrl(),
      cardSize: 'medium',
      title: 'Conta Já Cadastrada',
      previewText: 'Este e-mail já possui uma conta ativa na Essência Cósmica.',
      content: contentHtml,
    },
    { raw: ['content'] },
  );

  await sendBrevoEmail({ to: email, subject: 'Tentativa de cadastro - Conta existente', htmlContent });
}
