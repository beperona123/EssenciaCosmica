import type { Metadata } from "next";
import { Bodoni_Moda, Cormorant_Garamond, EB_Garamond, Cinzel } from "next/font/google";
import "./globals.css";

const bodoniModa = Bodoni_Moda({
  variable: "--font-bodoni-moda",
  subsets: ["latin"],
  display: "swap",
});

const cormorantGaramond = Cormorant_Garamond({
  variable: "--font-cormorant-garamond",
  subsets: ["latin"],
  display: "swap",
});

const ebGaramond = EB_Garamond({
  variable: "--font-eb-garamond",
  subsets: ["latin"],
  display: "swap",
});

const cinzel = Cinzel({
  variable: "--font-cinzel",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "Essência Cósmica",
  description: "Ritualistic symbolic commerce & Tarot-based experiences",
};

import { DesignSystemProvider } from "@/components/providers/DesignSystemProvider";
import { Toaster } from "@/components/ui/sonner";
import { FooterSection } from "@/components/sections/FooterSection";

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${bodoniModa.variable} ${cormorantGaramond.variable} ${ebGaramond.variable} ${cinzel.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-surface text-on-surface">
        <DesignSystemProvider>
          <div className="flex flex-col min-h-screen">
            {children}
            <FooterSection />
          </div>
        </DesignSystemProvider>
        <Toaster />
      </body>
    </html>
  );
}
