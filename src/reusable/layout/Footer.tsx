import { TransitionLink as Link } from "@/reusable/ui/TransitionLink";
import Image from "next/image";
import { Typography } from "@/reusable/ui/typography";
import { FaWhatsapp, FaInstagram, FaTiktok } from "react-icons/fa6";

export function Footer() {
  return (
    <footer className="w-full bg-surface-container-lowest border-t border-black/10 py-12 px-page-margin relative z-10 mt-auto">
      <div className="max-w-6xl mx-auto flex flex-col md:flex-row justify-between items-center md:items-start gap-8">

        {/* Left Side: Logo & Copyright */}
        <div className="flex flex-col items-center md:items-start">
          <Image src="/brand/logo_essencia_cosmica_horizontal.svg" alt="Essência Cósmica" width={180} height={50} className="mb-4 opacity-80" priority style={{ height: "auto" }} />
          <Typography variant="body" className="text-center md:text-left opacity-80 text-sm">
            © 2026 Essência Cósmica. Todos os direitos reservados.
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
            <Link href="#" className="hover:scale-110 hover:text-secondary transition-all duration-300 opacity-80 hover:opacity-100 text-on-surface">
              <FaWhatsapp className="w-5 h-5" />
            </Link>
            <Link href="#" className="hover:scale-110 hover:text-secondary transition-all duration-300 opacity-80 hover:opacity-100 text-on-surface">
              <FaInstagram className="w-5 h-5" />
            </Link>
            <Link href="#" className="hover:scale-110 hover:text-secondary transition-all duration-300 opacity-80 hover:opacity-100 text-on-surface">
              <FaTiktok className="w-5 h-5" />
            </Link>
          </div>
        </div>

      </div>
    </footer>
  );
}
