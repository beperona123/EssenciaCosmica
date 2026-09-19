import { generateEmailLayout } from './email/email-layout';
import { ExternalServiceError } from '@/lib/errors';

/** Brevo's `POST /v3/smtp/email` response body — carries the `messageId` a live-check polls for. */
export interface BrevoSendResult {
  messageId: string;
}

export async function sendOTPEmail(email: string, code: string): Promise<BrevoSendResult | null> {
  const apiKey = process.env.MOCK_OTP ? undefined : process.env.BREVO_API_KEY;
  if (!apiKey) {
    console.warn(`[DEV MODE] OTP for ${email} is ${code}`);
    return null;
  }

  const contentHtml = `
    <p>Código de Acesso Disponível!</p>
    <p>Utilize o código abaixo para validar seu acesso:</p>
    <div class="otp-box">${code}</div>
    <p>O código tem validade de <strong>15 minutos</strong>.</p>
    <p> Caso não tenha sido você que gerou esse código, entre em contato imeditamente através deste mesmo email para garantirmos a seguranca da sua conta.</p>
    <p>Atenciosamente, Equipe Essência Cósmica</p>
  `;

  const htmlContent = generateEmailLayout('Portal de Acesso', contentHtml);

  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'api-key': apiKey,
    },
    body: JSON.stringify({
      sender: { email: 'essenciacosmicacontato@gmail.com', name: 'Essência Cósmica' },
      to: [{ email }],
      subject: 'Seu código de acesso',
      htmlContent,
    }),
  });

  if (!response.ok) {
    throw new ExternalServiceError('Failed to send OTP email');
  }

  return (await response.json()) as BrevoSendResult;
}

export async function sendGoogleAccountNoticeEmail(email: string): Promise<void> {
  const apiKey = process.env.MOCK_OTP ? undefined : process.env.BREVO_API_KEY;
  if (!apiKey) {
    console.warn(`[DEV MODE] Google account notice for ${email}`);
    return;
  }

  const contentHtml = `
    <p>Saudações.</p>
    <p>Nossos oráculos revelam que sua jornada na Essência Cósmica foi iniciada através dos portais do Google.</p>
    <p>Para continuar sua exploração e acessar sua conta, por favor, retorne ao portal e <strong>escolha a opção de entrar com o Google</strong>.</p>
  `;

  const htmlContent = generateEmailLayout('Acesso à Conta', contentHtml);

  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'api-key': apiKey,
    },
    body: JSON.stringify({
      sender: { email: 'essenciacosmicacontato@gmail.com', name: 'Essência Cósmica' },
      to: [{ email }],
      subject: 'Acesso à sua conta',
      htmlContent,
    }),
  });

  if (!response.ok) {
    throw new ExternalServiceError('Failed to send Google account notice email');
  }
}

export async function sendExistingAccountNoticeEmail(email: string): Promise<void> {
  const apiKey = process.env.MOCK_OTP ? undefined : process.env.BREVO_API_KEY;
  if (!apiKey) {
    console.warn(`[DEV MODE] Existing account notice for ${email}`);
    return;
  }

  const contentHtml = `
    <p>Saudações.</p>
    <p>Identificamos uma tentativa de cadastro com este endereço de e-mail, mas você já possui uma conta ativa na Essência Cósmica.</p>
    <p>Caso tenha esquecido sua senha, você pode solicitar a redefinição de senha na página de login.</p>
    <p>Caso não tenha sido você, ignore esta mensagem ou entre em contato com nosso suporte.</p>
    <p>Atenciosamente, Equipe Essência Cósmica</p>
  `;

  const htmlContent = generateEmailLayout('Conta Já Cadastrada', contentHtml);

  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'api-key': apiKey,
    },
    body: JSON.stringify({
      sender: { email: 'essenciacosmicacontato@gmail.com', name: 'Essência Cósmica' },
      to: [{ email }],
      subject: 'Tentativa de cadastro - Conta existente',
      htmlContent,
    }),
  });

  if (!response.ok) {
    throw new ExternalServiceError('Failed to send existing account notice email');
  }
}
