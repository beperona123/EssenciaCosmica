import type { Metadata } from "next";
import { Suspense } from "react";
import { Cinzel_Decorative, Geist } from "next/font/google";
import "./globals.css";
import { siteMetadata } from "@/lib/seo/site";

// The design-system default fonts (DesignSystemProvider `typography`), self-hosted
// and preloaded; `designFonts.ts` maps the config names to these variables.
const cinzelDecorative = Cinzel_Decorative({
  variable: "--font-cinzel-decorative",
  weight: ["400", "700"],
  subsets: ["latin"],
  display: "swap",
});

const geist = Geist({
  variable: "--font-geist",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = siteMetadata();

import { DesignSystemProvider } from "@/reusable/providers/DesignSystemProvider";
import { MotionProvider } from "@/reusable/providers/MotionProvider";
import { Toaster } from "@/reusable/ui/sonner";
import { Footer } from "@/reusable/layout/Footer";
import { HideOnAdminRoute } from "@/reusable/layout/HideOnAdminRoute";
import { AuthProvider } from "@/features/auth/providers/AuthProvider";
import { TransitionProvider } from "@/reusable/providers/TransitionProvider";
import { PageTransitionOverlay } from "@/reusable/layout/PageTransitionOverlay";
import { RemotePreviewDebugConsole } from "@/reusable/providers/RemotePreviewDebugConsole";
import { CookieConsentBanner } from "@/features/consent/components/CookieConsentBanner";
import { CONSENT_PREPAINT_SCRIPT } from "@/features/consent/consentCookie";

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="pt-BR"
      className={`${cinzelDecorative.variable} ${geist.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: CONSENT_PREPAINT_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col">
        <MotionProvider>
          <DesignSystemProvider>
            <Suspense fallback={null}>
              <AuthProvider>
                <TransitionProvider>
                  <PageTransitionOverlay />
                  <div className="flex flex-col min-h-screen">
                    {children}
                    {/* The footer reads the store config per request, so it sits in its own boundary
                        instead of turning the whole page above it into a streamed hole. */}
                    <Suspense fallback={null}>
                      <HideOnAdminRoute>
                        <Footer />
                      </HideOnAdminRoute>
                    </Suspense>
                  </div>
                </TransitionProvider>
              </AuthProvider>
            </Suspense>
          </DesignSystemProvider>
          {/* Rendered in the static shell so first-time visitors paint it with FCP (no Suspense reveal delay);
              the pre-paint script in <head> hides it before paint when valid consent exists. */}
          <CookieConsentBanner />
          <Toaster />
          <RemotePreviewDebugConsole enabled={process.env.REMOTE_PREVIEW_MODE === '1'} />
        </MotionProvider>
      </body>
    </html>
  );
}
