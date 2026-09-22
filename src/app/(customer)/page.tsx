"use client";

import { FoundersSection } from "@/features/home/components/FoundersSection";
import { HeroSection } from "@/features/home/components/HeroSection";
import { DifferentialsSection } from "@/features/home/components/DifferentialsSection";
import { FaqSection } from "@/features/home/components/FaqSection";



export default function Home() {
  return (
    <main className="flex flex-col min-h-screen w-full overflow-hidden">
      <HeroSection />


      {/* 2. Interactive Wheel Section */}
      <DifferentialsSection />

      {/* 3. Founders Section */}
      <FoundersSection />

      <FaqSection />
    </main>
  );
}
