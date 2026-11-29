import { Suspense } from "react";
import { FoundersSection } from "@/features/home/components/FoundersSection";
import { HeroSection } from "@/features/home/components/HeroSection";
import { HeroCtaPlaceholder, HeroFeaturedCta } from "@/features/home/components/HeroFeaturedCta";
import { DifferentialsSection } from "@/features/home/components/DifferentialsSection";
import { FaqSection } from "@/features/home/components/FaqSection";

// The page itself waits for nothing, so with cacheComponents it is part of the prerendered static
// shell and the hero paints with the HTML. Only the hero CTA (home-featured-product-hero: the
// featured product's link and remaining units) is resolved per request, in its own boundary, so a
// deleted or sold-out product is never frozen into the build.
export default function Home() {
  return (
    <main className="flex flex-col min-h-screen w-full overflow-hidden">
      <HeroSection
        cta={
          <Suspense fallback={<HeroCtaPlaceholder />}>
            <HeroFeaturedCta />
          </Suspense>
        }
      />

      {/* Below the fold, in its own boundary: React streams a completed boundary larger than its
          inline budget (~12.8 KB with the shell) as a hidden segment revealed later by script, and
          the root layout's boundary holds the whole page. Keeping these sections apart keeps the
          hero inside that budget, so it paints with the HTML; they are revealed right after. */}
      <Suspense fallback={null}>
        {/* 2. Interactive Wheel Section */}
        <DifferentialsSection />

        {/* 3. Founders Section */}
        <FoundersSection />

        <FaqSection />
      </Suspense>
    </main>
  );
}
