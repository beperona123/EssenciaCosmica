import { connection } from "next/server";
import { FoundersSection } from "@/features/home/components/FoundersSection";
import { HeroSection } from "@/features/home/components/HeroSection";
import { DifferentialsSection } from "@/features/home/components/DifferentialsSection";
import { FaqSection } from "@/features/home/components/FaqSection";
import { HOME_FEATURED } from "@/features/home/featuredProducts";
import { getFeaturedProduct } from "@/services/products/featured-product.service";

// home-featured-product-hero: the hero's product is resolved per request from
// the cached catalog (tag CATALOG), so its link and remaining units are live.
export default async function Home() {
  // Render per request, like /produtos: a build-time prerender would freeze the hero's product and
  // units and ignore catalog invalidations (the e2e showed a deleted product's link surviving).
  await connection();
  const featured = await getFeaturedProduct(HOME_FEATURED);
  return (
    <main className="flex flex-col min-h-screen w-full overflow-hidden">
      <HeroSection featured={featured} />

      {/* 2. Interactive Wheel Section */}
      <DifferentialsSection />

      {/* 3. Founders Section */}
      <FoundersSection />

      <FaqSection />
    </main>
  );
}
