import { providerFailure } from '@/lib/errors';
import { isMockEnabled } from '@/lib/env';
import { parseProviderResponse } from '@/lib/providerContract';
import { brevoSendResultSchema, type BrevoSendResult } from './brevo.schema';
import { logError } from '@/lib/log';

/** Brevo's `POST /v3/smtp/email` response body — carries the `messageId` a live-check polls for. */
export type { BrevoSendResult } from './brevo.schema';

export const EMAIL_SENDER = { email: 'noreply@lojaessenciacosmica.com.br', name: 'Essência Cósmica' } as const;

export async function sendBrevoEmail(params: {
  to: string;
  subject: string;
  htmlContent: string;
}): Promise<BrevoSendResult | null> {
  const apiKey = isMockEnabled('MOCK_OTP') ? undefined : process.env.BREVO_API_KEY;
  if (!apiKey) {
    logError('brevoSender', `[DEV MODE] Email "${params.subject}" not sent (no BREVO_API_KEY / MOCK_OTP set)`);
    return null;
  }

  // The subject and status are for the server log only: an `ExternalServiceError`
  // reaches a client as generic copy (`user-safe-error-messages` D5).
  let response: Response;
  try {
    response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'api-key': apiKey,
      },
      body: JSON.stringify({
        sender: EMAIL_SENDER,
        to: [{ email: params.to }],
        subject: params.subject,
        htmlContent: params.htmlContent,
      }),
    });
  } catch (cause) {
    throw await providerFailure('Brevo', 'sendEmail', cause, {
      message: `Brevo unreachable sending "${params.subject}"`,
    });
  }

  if (!response.ok) {
    throw await providerFailure('Brevo', 'sendEmail', response, {
      message: `Brevo refused "${params.subject}" (HTTP ${response.status})`,
    });
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch (cause) {
    throw await providerFailure('Brevo', 'sendEmail', response, {
      message: `Brevo sent an unreadable response for "${params.subject}"`,
      cause,
    });
  }
  return parseProviderResponse('Brevo', brevoSendResultSchema, body);
}
