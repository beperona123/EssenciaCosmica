import { ExternalServiceError } from '@/lib/errors';
import { isMockEnabled } from '@/lib/env';
import { parseProviderResponse } from '@/lib/providerContract';
import { brevoSendResultSchema, type BrevoSendResult } from './brevo.schema';

/** Brevo's `POST /v3/smtp/email` response body — carries the `messageId` a live-check polls for. */
export type { BrevoSendResult } from './brevo.schema';

const SENDER = { email: 'essenciacosmicacontato@gmail.com', name: 'Essência Cósmica' };

export async function sendBrevoEmail(params: {
  to: string;
  subject: string;
  htmlContent: string;
}): Promise<BrevoSendResult | null> {
  const apiKey = isMockEnabled('MOCK_OTP') ? undefined : process.env.BREVO_API_KEY;
  if (!apiKey) {
    console.warn(`[DEV MODE] Email "${params.subject}" to ${params.to} not sent (no BREVO_API_KEY / MOCK_OTP set)`);
    return null;
  }

  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'api-key': apiKey,
    },
    body: JSON.stringify({
      sender: SENDER,
      to: [{ email: params.to }],
      subject: params.subject,
      htmlContent: params.htmlContent,
    }),
  });

  if (!response.ok) {
    throw new ExternalServiceError(`Failed to send email: ${params.subject}`);
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new ExternalServiceError(`Failed to send email: ${params.subject}`);
  }
  return parseProviderResponse('Brevo', brevoSendResultSchema, body);
}
