import nodemailer from 'nodemailer';
import { ExternalServiceError, InfrastructureError } from '@/lib/errors';
import { EMAIL_SENDER } from './brevoSender';
import type { InlineImageAttachment } from './emailImages';

const SMTP_HOST = 'smtp-relay.brevo.com';
const SMTP_PORT = 587;

function requiredSetting(name: 'BREVO_SMTP_USER' | 'BREVO_SMTP_KEY'): string {
  const value = process.env[name]?.trim();
  if (!value) throw new InfrastructureError(`${name} não configurado`);
  return value;
}

/**
 * Sends through Brevo's SMTP relay — the only Brevo path that carries inline (`cid:`)
 * images, which its HTTP API can't. Used for every dev email and as the fallback
 * elsewhere (transactional-email-presentation "Email images are delivered reliably").
 */
export async function sendBrevoSmtpEmail(params: {
  to: string;
  subject: string;
  html: string;
  attachments: InlineImageAttachment[];
}): Promise<{ messageId: string }> {
  const transport = nodemailer.createTransport({
    host: SMTP_HOST,
    port: SMTP_PORT,
    secure: false,
    requireTLS: true,
    auth: { user: requiredSetting('BREVO_SMTP_USER'), pass: requiredSetting('BREVO_SMTP_KEY') },
  });

  try {
    const info = await transport.sendMail({
      from: { address: EMAIL_SENDER.email, name: EMAIL_SENDER.name },
      to: params.to,
      subject: params.subject,
      html: params.html,
      attachments: params.attachments,
    });
    return { messageId: info.messageId };
  } catch (cause) {
    // The subject is for the server log only: an `ExternalServiceError` reaches a client as generic copy.
    throw new ExternalServiceError(`Brevo SMTP relay refused "${params.subject}"`, { cause });
  }
}
