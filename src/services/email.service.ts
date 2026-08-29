import { generateEmailLayout } from './email/email-layout';

export async function sendOTPEmail(email: string, code: string): Promise<void> {
  const apiKey = process.env.BREVO_API_KEY;
  if (!apiKey) {
    console.warn(`[DEV MODE] OTP for ${email} is ${code}`);
    return;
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
    throw new Error('Failed to send OTP email');
  }
}

export async function sendGoogleAccountNoticeEmail(email: string): Promise<void> {
  const apiKey = process.env.BREVO_API_KEY;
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
    throw new Error('Failed to send Google account notice email');
  }
}
