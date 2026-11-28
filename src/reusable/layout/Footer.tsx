import { TransitionLink as Link } from "@/reusable/ui/TransitionLink";
import Image from "next/image";
import { Typography } from "@/reusable/ui/typography";
import { FaWhatsapp, FaInstagram, FaTiktok, FaEnvelope } from "react-icons/fa6";
import { connection } from "next/server";
import { cacheLife, cacheTag } from "next/cache";
import { getFresh as getStoreConfig } from '@/services/config/store-config.service';
import { storeLegalIdentity } from '@/lib/storeLegalIdentity';
import { CACHE_TAGS } from '@/lib/cache/tags';

async function getCachedFooterConfig() {
  'use cache';
  cacheLife('storefront');
  cacheTag(CACHE_TAGS.STORE_CONFIG);
  return getStoreConfig();
}

export async function Footer() {
  await connection();
  const config = await getCachedFooterConfig();
  const { legalText, addressText } = storeLegalIdentity(config);

  return (
    <footer className="w-full bg-surface border-t border-black/10 py-12 px-page-margin relative z-10 mt-auto">
      <div className="max-w-6xl mx-auto flex flex-col md:flex-row justify-between items-center md:items-start gap-8">

        {/* Left Side: Logo & Copyright */}
        <div className="flex flex-col items-center md:items-start">
          <Image src="/brand/logo_essencia_cosmica_horizontal.svg" alt="Essência Cósmica" width={180} height={50} className="mb-4 opacity-80" style={{ width: "180px", height: "auto" }} />
          <Typography variant="body" className="text-center md:text-left opacity-80 text-sm text-[color:var(--color-text-on-image-light)]">
            {legalText}
          </Typography>
          <Typography variant="body" className="text-center md:text-left opacity-80 text-sm text-[color:var(--color-text-on-image-light)]">
            {addressText}
          </Typography>
        </div>

        {/* Right Side: Links & Social Icons */}
        <div className="flex flex-col items-center md:items-end gap-4">
          <div className="flex flex-col items-center md:items-end gap-2">
            <Link href="/privacidade" className="group">
              <Typography variant="footerLink" as="span">Política de Privacidade e Cookies</Typography>
            </Link>
            <Link href="/termos" className="group">
              <Typography variant="footerLink" as="span">Termos e Condições de Uso</Typography>
            </Link>
            <Link href="/trocas-e-envio" className="group">
              <Typography variant="footerLink" as="span">Trocas e Devoluções</Typography>
            </Link>
          </div>

          <div className="flex gap-4 items-center mt-2">
            {config.whatsappUrl && (
              <a href={config.whatsappUrl} target="_blank" rel="noopener noreferrer" aria-label="WhatsApp" className="hover:scale-110 hover:text-secondary transition-all duration-300 opacity-80 hover:opacity-100 text-[color:var(--color-text-on-image-light)]">
                <FaWhatsapp className="w-5 h-5" />
              </a>
            )}
            {config.instagramUrl && (
              <a href={config.instagramUrl} target="_blank" rel="noopener noreferrer" aria-label="Instagram" className="hover:scale-110 hover:text-secondary transition-all duration-300 opacity-80 hover:opacity-100 text-[color:var(--color-text-on-image-light)]">
                <FaInstagram className="w-5 h-5" />
              </a>
            )}
            {config.tiktokUrl && (
              <a href={config.tiktokUrl} target="_blank" rel="noopener noreferrer" aria-label="TikTok" className="hover:scale-110 hover:text-secondary transition-all duration-300 opacity-80 hover:opacity-100 text-[color:var(--color-text-on-image-light)]">
                <FaTiktok className="w-5 h-5" />
              </a>
            )}
            {config.contactEmail && (
              // AD41: the address is readable, not just an icon.
              <a href={`mailto:${config.contactEmail}`} aria-label={`E-mail ${config.contactEmail}`} className="flex items-center gap-2 hover:text-secondary transition-all duration-300 opacity-80 hover:opacity-100 text-[color:var(--color-text-on-image-light)]">
                <FaEnvelope className="w-5 h-5 shrink-0" aria-hidden="true" />
                <Typography as="span" variant="body" color="inherit" className="!text-sm break-all">
                  {config.contactEmail}
                </Typography>
              </a>
            )}
          </div>
        </div>

      </div>
    </footer>
  );
}
