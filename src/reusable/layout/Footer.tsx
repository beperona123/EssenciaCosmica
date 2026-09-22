import { TransitionLink as Link } from "@/reusable/ui/TransitionLink";
import Image from "next/image";
import { Typography } from "@/reusable/ui/typography";
import { FaWhatsapp, FaInstagram, FaTiktok, FaEnvelope } from "react-icons/fa6";
import { getFresh as getStoreConfig } from '@/services/config/store-config.service';

// Static fallback for when StoreConfig.cnpj/razaoSocial haven't been set yet
// (they default blank at the DB layer — see store-config spec). This is the
// store's real registered legal identity, not a placeholder: unlike the old
// fabricated "© 2026 Essência Cósmica" copy this change replaces, showing
// this before an admin re-enters it in the config form is still accurate.
const FALLBACK_RAZAO_SOCIAL = '69.137.874 JULIANA DA SILVA SOUZA';
const FALLBACK_CNPJ = '69.137.874/0001-91';
const FALLBACK_ADDRESS = 'Travessa Maria Helena, 08, Vila Monumento, São Paulo SP';

export async function Footer() {
  const config = await getStoreConfig();

  const formatCnpj = (cnpj: string) => {
    const raw = cnpj.replace(/[^\d]/g, '');
    if (raw.length === 14) {
      return raw.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
    }
    return cnpj;
  };

  // Both-or-neither: a partially-filled StoreConfig (e.g. razaoSocial set,
  // cnpj still blank mid-edit) must never mix a real admin-entered value
  // with the fallback for the other field — that would misattribute the
  // fallback's real CNPJ to a different company name.
  const hasRealLegalIdentity = Boolean(config.razaoSocial && config.cnpj);
  const razaoSocial = hasRealLegalIdentity ? config.razaoSocial : FALLBACK_RAZAO_SOCIAL;
  const cnpj = hasRealLegalIdentity ? config.cnpj : FALLBACK_CNPJ;
  const legalText = `${razaoSocial} - CNPJ: ${formatCnpj(cnpj)}. Todos os direitos reservados.`;

  // Same both-or-neither rule as legal identity: a partially-filled address
  // (e.g. bairro still blank mid-edit) must never mix real and fallback
  // parts — fall back to the whole real address instead of a hybrid.
  const hasRealAddress = Boolean(
    config.logradouro && config.numero && config.bairro && config.municipio && config.uf,
  );
  const addressText = hasRealAddress
    ? `${config.logradouro}, ${config.numero}${config.complemento ? `, ${config.complemento}` : ''}, ${config.bairro}, ${config.municipio} ${config.uf}`
    : FALLBACK_ADDRESS;

  return (
    <footer className="w-full bg-surface border-t border-black/10 py-12 px-page-margin relative z-10 mt-auto">
      <div className="max-w-6xl mx-auto flex flex-col md:flex-row justify-between items-center md:items-start gap-8">

        {/* Left Side: Logo & Copyright */}
        <div className="flex flex-col items-center md:items-start">
          <Image src="/brand/logo_essencia_cosmica_horizontal.svg" alt="Essência Cósmica" width={180} height={50} className="mb-4 opacity-80" priority style={{ height: "auto" }} />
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
              <a href={`mailto:${config.contactEmail}`} aria-label="E-mail" className="hover:scale-110 hover:text-secondary transition-all duration-300 opacity-80 hover:opacity-100 text-[color:var(--color-text-on-image-light)]">
                <FaEnvelope className="w-5 h-5" />
              </a>
            )}
          </div>
        </div>

      </div>
    </footer>
  );
}
