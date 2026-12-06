import { Suspense } from "react";
import { getImageProps } from "next/image";
import { HeroRitual } from "@/features/home/components/premium/HeroRitual";
import { HeroRitualCta, HeroRitualCtaPlaceholder, HomeBelowFold } from "@/features/home/components/premium/HomeFeatured";

// The page itself waits for nothing, so with cacheComponents it is part of the prerendered static
// shell and the hero paints with the HTML. Only what reads the featured product (link, remaining
// units, batch state) is resolved per request, in its own boundaries, so a deleted or sold-out
// product is never frozen into the build. Keeping the sections below the fold in a separate
// boundary also keeps the hero inside React's inline chunk budget (~12.8 KB).
export default function Home() {
  // Preload the mobile LCP image: tells the browser to fetch it immediately (before parsing the
  // body), reducing the resource load delay sub-phase of LCP. React 19 hoists <link> to <head>.
  const { props: { srcSet: mobileHeroSrcSet } } = getImageProps({
    src: "/images/hero_desejo_mobile.webp",
    alt: "",
    fill: true,
    sizes: "100vw",
  });

  return (
    <main className="flex min-h-screen w-full flex-col overflow-x-clip">
      {/* Preload the paper-intro tile (LCP element on the home page): discovered late via CSS
          background-image, so without this preload the browser only requests it after the
          stylesheet is parsed — adding ~1.7 s to the simulated LCP on slow 4G. */}
      <link rel="preload" as="image" href="/images/tile_bottom.avif" type="image/avif" fetchPriority="high" />
      <link
        rel="preload"
        as="image"
        imageSrcSet={mobileHeroSrcSet}
        imageSizes="100vw"
        fetchPriority="high"
      />
      <HeroRitual
        cta={
          <Suspense fallback={<HeroRitualCtaPlaceholder />}>
            <HeroRitualCta />
          </Suspense>
        }
      />
      <Suspense fallback={null}>
        <HomeBelowFold />
      </Suspense>
    </main>
  );
}
