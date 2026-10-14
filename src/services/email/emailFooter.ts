import type { StoreConfig } from '@/services/config/store-config.service';
import { storeLegalIdentity } from '@/lib/storeLegalIdentity';
import { EMAIL_COLORS } from './brandColors';
import { escapeHtml } from './renderEmail';

export interface EmailFooterVars {
  footerLegal: string;
  footerAddress: string;
  /** Raw HTML — already escaped here; render with `raw: ['footerLinks']`. */
  footerLinks: string;
}

type FooterConfig = Parameters<typeof storeLegalIdentity>[0] &
  Pick<StoreConfig, 'whatsappUrl' | 'instagramUrl' | 'tiktokUrl' | 'contactEmail'>;

const isHttpUrl = (value: string): boolean => /^https?:\/\//i.test(value);

/**
 * The shared footer every transactional email ends with (transactional-email-presentation
 * "Every email carries a shared footer"): the same legal identity the site footer shows,
 * plus text links (not icons — images may be blocked) to each configured channel.
 */
export function buildEmailFooterVars(config: FooterConfig): EmailFooterVars {
  const { legalText, addressText } = storeLegalIdentity(config);

  const channels: Array<[label: string, href: string | null]> = [
    ['Instagram', config.instagramUrl && isHttpUrl(config.instagramUrl) ? config.instagramUrl : null],
    ['WhatsApp', config.whatsappUrl && isHttpUrl(config.whatsappUrl) ? config.whatsappUrl : null],
    ['TikTok', config.tiktokUrl && isHttpUrl(config.tiktokUrl) ? config.tiktokUrl : null],
    ['E-mail', config.contactEmail ? `mailto:${config.contactEmail}` : null],
  ];

  const footerLinks = channels
    .filter((channel): channel is [string, string] => channel[1] !== null)
    .map(
      ([label, href]) =>
        `<a href="${escapeHtml(href)}" style="color:${EMAIL_COLORS.starlight};text-decoration:none;">${label}</a>`,
    )
    .join(`<span style="color:${EMAIL_COLORS.outline};">&nbsp;&nbsp;&middot;&nbsp;&nbsp;</span>`);

  return { footerLegal: legalText, footerAddress: addressText, footerLinks };
}
