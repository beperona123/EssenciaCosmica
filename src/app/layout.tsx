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

// Public pages otherwise qualify for full static prerendering (no dynamic
// API is used elsewhere in the tree), which would freeze the Footer's
// StoreConfig read at build time forever. ISR bounds staleness to the same
// 30s the in-process store-config cache already uses.
export const revalidate = 30;

import { DesignSystemProvider } from "@/reusable/providers/DesignSystemProvider";
import { Toaster } from "@/reusable/ui/sonner";
import { Footer } from "@/reusable/layout/Footer";
import { AuthProvider } from "@/features/auth/providers/AuthProvider";
import { TransitionProvider } from "@/reusable/providers/TransitionProvider";
import { PageTransitionOverlay } from "@/reusable/layout/PageTransitionOverlay";
import { TransitionRouterTracker } from "@/reusable/providers/TransitionRouterTracker";
import { RemotePreviewDebugConsole } from "@/reusable/providers/RemotePreviewDebugConsole";
import { CookieConsentBanner } from "@/features/consent/components/CookieConsentBanner";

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
      <body className="min-h-full flex flex-col">
        <DesignSystemProvider>
          <AuthProvider>
            <TransitionProvider>
              <TransitionRouterTracker />
              <PageTransitionOverlay />
              <div className="flex flex-col min-h-screen">
                {children}
                <Footer />
              </div>
            </TransitionProvider>
          </AuthProvider>
        </DesignSystemProvider>
        <CookieConsentBanner />
        <Toaster />
        <RemotePreviewDebugConsole enabled={process.env.REMOTE_PREVIEW_MODE === '1'} />
      </body>
    </html>
  );
}
