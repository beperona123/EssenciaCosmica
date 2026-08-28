export async function sendOTPEmail(email: string, code: string): Promise<void> {
  const apiKey = process.env.BREVO_API_KEY;
  if (!apiKey) {
    console.warn(`[DEV MODE] OTP for ${email} is ${code}`);
    return;
  }

  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'api-key': apiKey,
    },
    body: JSON.stringify({
      sender: { email: 'essenciacosmicacontato@gmail.com', name: 'Essência Cósmica' },
      to: [{ email }],
      subject: 'Seu código de acesso - Essência Cósmica',
      htmlContent: `<p>Seu código de acesso é: <strong>${code}</strong>. Válido por 15 minutos.</p>`,
    }),
  });

  if (!response.ok) {
    throw new Error('Failed to send OTP email');
  }
}
