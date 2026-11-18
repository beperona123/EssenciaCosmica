import { FoundersSection } from "@/features/home/components/FoundersSection";
import { HeroSection } from "@/features/home/components/HeroSection";
import { DifferentialsSection } from "@/features/home/components/DifferentialsSection";
import { FaqSection } from "@/features/home/components/FaqSection";
import { getFeaturedProduct } from "@/services/products/featured-product.service";

// home-featured-product-hero: the hero's product is resolved on the server from
// the cached catalog (tag CATALOG), so its link and remaining units are live.
export default async function Home() {
  const featured = await getFeaturedProduct();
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
