import type { Metadata } from "next";
import { Suspense } from "react";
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

import { DesignSystemProvider } from "@/reusable/providers/DesignSystemProvider";
import { Toaster } from "@/reusable/ui/sonner";
import { Footer } from "@/reusable/layout/Footer";
import { HideOnAdminRoute } from "@/reusable/layout/HideOnAdminRoute";
import { AuthProvider } from "@/features/auth/providers/AuthProvider";
import { TransitionProvider } from "@/reusable/providers/TransitionProvider";
import { PageTransitionOverlay } from "@/reusable/layout/PageTransitionOverlay";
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
          <Suspense fallback={null}>
            <AuthProvider>
              <TransitionProvider>
                <PageTransitionOverlay />
                <div className="flex flex-col min-h-screen">
                  {children}
                  <HideOnAdminRoute>
                    <Footer />
                  </HideOnAdminRoute>
                </div>
              </TransitionProvider>
            </AuthProvider>
          </Suspense>
        </DesignSystemProvider>
        {/* Reads the URL (usePathname): without this boundary dynamic routes cannot be prerendered. */}
        <Suspense fallback={null}>
          <CookieConsentBanner />
        </Suspense>
        <Toaster />
        <RemotePreviewDebugConsole enabled={process.env.REMOTE_PREVIEW_MODE === '1'} />
      </body>
    </html>
  );
}
