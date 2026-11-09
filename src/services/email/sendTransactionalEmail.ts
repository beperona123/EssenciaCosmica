import { getTier, isMockEnabled } from '@/lib/env';
import { get as getStoreConfig } from '@/services/config/store-config.service';
import { LAYOUT_GENERIC_HTML } from './templates/compiled/layout-generic.template';
import { LAYOUT_OTP_HTML } from './templates/compiled/layout-otp.template';
import { renderTemplate } from './renderEmail';
import { buildEmailFooterVars } from './emailFooter';
import {
  arePublicEmailImagesReachable,
  emailImageAttachments,
  emailImageVars,
  type EmailImageMode,
} from './emailImages';
import { sendBrevoEmail, type BrevoSendResult } from './brevoSender';
import { sendBrevoSmtpEmail } from './smtpSender';
import { logError, logWarn } from '@/lib/log';

const TEMPLATES = {
  generic: LAYOUT_GENERIC_HTML,
  otp: LAYOUT_OTP_HTML,
} as const;

export interface TransactionalEmail {
  to: string;
  subject: string;
  template: keyof typeof TEMPLATES;
  /** The template's own variables (title, previewText, …). Images and footer are added here. */
  vars: Record<string, string>;
  /** Keys of `vars` holding trusted, already-escaped HTML. */
  raw?: string[];
}

/**
 * The one way every transactional email is sent (transactional-email-presentation
 * "Email images are delivered reliably"):
 * - `dev`: Brevo SMTP relay with inline (`cid:`) images — localhost URLs can't be fetched
 *   by a mail client, and Brevo's HTTP API has no inline images.
 * - `staging`/`production`: Brevo HTTP API with public image URLs; SMTP with inline images
 *   when those URLs don't answer with an image, or when the API send fails.
 * - `test`: HTTP API only (mocked by the suites) — no probe, no fallback.
 */
export async function sendTransactionalEmail(email: TransactionalEmail): Promise<BrevoSendResult | null> {
  if (isMockEnabled('MOCK_OTP')) {
    logWarn('email', `[MOCK] Email "${email.subject}" not sent (MOCK_OTP set)`);
    return null;
  }

  const footer = buildEmailFooterVars(await getStoreConfig());
  const render = (mode: EmailImageMode): string =>
    renderTemplate(
      TEMPLATES[email.template],
      { ...email.vars, ...emailImageVars(mode), ...footer },
      { raw: [...(email.raw ?? []), 'footerLinks'] },
    );
  const viaSmtp = () =>
    sendBrevoSmtpEmail({ to: email.to, subject: email.subject, html: render('cid'), attachments: emailImageAttachments() });
  const viaApi = () => sendBrevoEmail({ to: email.to, subject: email.subject, htmlContent: render('url') });

  const tier = getTier();
  if (tier === 'dev') return viaSmtp();
  if (tier === 'test') return viaApi();

  if (!(await arePublicEmailImagesReachable())) {
    logError('email', `public images unreachable; sending "${email.subject}" via SMTP with inline images`);
    return viaSmtp();
  }
  try {
    return await viaApi();
  } catch (error) {
    logError('email', `Brevo API send failed for "${email.subject}"; retrying via SMTP`, error);
    return viaSmtp();
  }
}
