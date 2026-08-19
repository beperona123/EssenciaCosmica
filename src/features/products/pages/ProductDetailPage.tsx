"use client";

import React from 'react';
import { useParams } from 'next/navigation';
import { PublicHeader } from '@/reusable/layout/PublicHeader';
import { Footer } from '@/reusable/layout/Footer';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { RoughCard } from '@/reusable/ui/RoughCard';
import { mockProducts } from '../data/mockProducts';
import { ShoppingCart } from 'lucide-react';

export function ProductDetailPage() {
  const { id } = useParams<{ id: string }>();
  const product = mockProducts.find(p => p.id === id) || mockProducts[0]; // fallback for demo purposes

  const isOutOfStock = product.stock === 0;

  const formatPrice = (price: number) => {
    return price.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  };

  return (
    <main className="min-h-screen flex flex-col bg-background text-on-surface">
      {/* Minimalist Header */}
      <PublicHeader animateIntro={false} />

      <div className="flex-1 flex flex-col md:flex-row pb-[10vh] pt-[23vh] px-page-margin gap-8 md:gap-12 lg:gap-20 ">

        {/* Desktop Left Gallery (60%) - Hidden on Mobile */}
        <div className="hidden md:block w-full md:w-[60%]">
          <div className="grid grid-cols-2 gap-4">
            {product.media.galleryImages.slice(0, 6).map((img, idx) => (
              <div key={idx} className="w-full aspect-[4/5] bg-surface-container overflow-hidden rounded-xl shadow-md">
                <img src={img} alt={`${product.name} - imagem ${idx + 1}`} className="w-full h-full object-cover" />
              </div>
            ))}
          </div>
        </div>

        {/* Right Info (40% Desktop, 100% Mobile) - Everything wrapped in RoughCard */}
        <div className="w-full md:w-[40%] flex flex-col md:pt-8">
          <RoughCard
            containerClassName="w-full h-full"
            noiseScale={30}
            noiseFrequency={0.03}
            className="p-6 md:p-10 flex flex-col h-full"
            backgroundContent={
              <>
                {/* Texture Background */}
                <div
                  className="absolute inset-0 z-0 pointer-events-none opacity-30 "
                  style={{
                    backgroundImage: "url('/images/Cloth_Tile_Texture.png')",
                    backgroundRepeat: "repeat",
                    backgroundSize: "600px"
                  }}
                />
                <div className="absolute inset-0 z-0 pointer-events-none bg-gradient-to-b from-transparent via-transparent to-transparent mix-color-multiply h-[40%]" />
              </>
            }>
            <div className="z-20 flex flex-col w-full h-full">

              {/* --- MOBILE ONLY: Header & Carousel --- */}
              <div className="flex flex-col md:hidden">
                <Typography variant="label" className="text-lg tracking-widest opacity-70 mb-1 !text-black">
                  {product.category}
                </Typography>
                <Typography variant="h1" color="highlight-light-bg" className="mt-2 !drop-shadow-none">
                  {product.name}
                </Typography>
                <Typography variant="body" className="text-sm font-medium opacity-80 mt-1 !text-black">
                  {product.attributes.aromas.join(' • ')}
                </Typography>

                <div className="flex overflow-x-auto snap-x snap-mandatory gap-4 py-6 scrollbar-hide w-[calc(100%+3rem)] -mx-6 px-6">
                  {product.media.galleryImages.map((img, idx) => (
                    <div key={idx} className="w-[85%] flex-none snap-center aspect-[4/5] bg-surface-container overflow-hidden rounded-xl shadow-md">
                      <img src={img} alt={`${product.name} - imagem ${idx + 1}`} className="w-full h-full object-cover" />
                    </div>
                  ))}
                </div>
              </div>

              {/* --- DESKTOP ONLY: Header --- */}
              <div className="hidden md:flex flex-col">
                <Typography variant="label" className="text-lg tracking-widest opacity-70 mb-1 !text-black">
                  {product.category}
                </Typography>
                <Typography variant="h1" color="highlight-light-bg" className="mt-3">
                  {product.name}
                </Typography>
                <Typography variant="body" className="text-sm font-medium opacity-80 !text-black">
                  {product.attributes.aromas.join(' • ')}
                </Typography>
              </div>

              {/* General Info & Price */}
              <Typography variant="body" className="leading-relaxed opacity-90 mt-2 md:mt-6 !text-black text-left">
                {product.information.description}
              </Typography>

              <div className="flex justify-start items-end gap-3 mt-4">
                <Typography variant="body" className="font-medium text-3xl lg:!text-5xl !text-black">
                  R$ {formatPrice(product.pricing.finalPrice)}
                </Typography>
                {product.pricing.isDiscounted && (
                  <div className='flex flex-row justify-center items-end gap-2'>
                    <Typography variant="label" className="line-through text-2xl opacity-50 !text-black">
                      R$ {formatPrice(product.pricing.basePrice)}
                    </Typography>
                    <div className="flex items-center justify-center bg-green-100 px-2 py-0.5 rounded w-fit lg:mb-1">
                      <Typography variant="label" className="text-green-800 text-sm font-bold">
                        {product.pricing.discountPercentage}% OFF
                      </Typography>
                    </div>
                  </div>
                )}
              </div>

              <Typography variant="label" className="text-sm opacity-80 mt-2 !text-black text-left">
                {isOutOfStock ? 'Mais unidades em breve' : `Restam ${product.stock} unidades`}
              </Typography>

              {/* Action Buttons */}
              <div className="flex flex-col xl:flex-row gap-4 mt-10 mb-2">
                <Button
                  variant={isOutOfStock ? "outline" : "default"}
                  size="lg"
                  className="flex-1 py-5 lg:py-10 text-lg shadow-xl"
                  disabled={isOutOfStock}
                >
                  {isOutOfStock ? 'Esgotado' : 'Comprar agora'}
                </Button>
                <Button
                  variant="outline"
                  size="lg"
                  className="flex-none lg:py-10 border-primary-container transition-all hover:bg-primary-container hover:text-white bg-white/20"
                  disabled={isOutOfStock}
                >
                  <ShoppingCart className="w-5 h-5 mr-2" />
                  Adicionar ao carrinho
                </Button>
              </div>

              <hr className="w-full border-black/10 my-8" />

              {/* Experiência Sensorial */}
              <div className="flex flex-col w-full text-left">
                <Typography variant="h3" className="mb-6 !text-black text-left">
                  Experiência Sensorial
                </Typography>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-12 gap-y-6 text-left w-full mt-2">
                  {Object.entries(product.information.sensoryExperience).map(([key, value]) => (
                    <div key={key} className="flex flex-col">
                      <Typography variant="body" color="highlight-light-bg" className="font-bold text-lg">{key}</Typography>
                      <Typography variant="body" className="!text-black opacity-90">{value}</Typography>
                    </div>
                  ))}
                </div>
              </div>

              <hr className="w-full border-black/10 my-8" />

              {/* Ritual */}
              <div className="flex flex-col w-full text-left">
                <Typography variant="h3" className="mb-6 !text-black text-left">
                  Ritual
                </Typography>
                <Typography variant="body" className="text-base mb-6 !text-black opacity-90 text-left">
                  {product.information.ritual.prePhrase}
                </Typography>
                <Typography variant="h4" color="highlight-light-bg" className="font-body leading-tight mb-6 text-left">
                  {product.information.ritual.phrase}
                </Typography>
                <Typography variant="body" className="text-base leading-relaxed !text-black opacity-90 text-left">
                  {product.information.ritual.complementaryText}
                </Typography>
              </div>

              <hr className="w-full border-black/10 my-8" />

              {/* Conteúdo */}
              <div className="flex flex-col w-full text-left">
                <Typography variant="h3" className="mb-4 !text-black text-left">
                  Conteúdo
                </Typography>
                <div className="flex flex-col gap-1 mb-4">
                  <Typography variant="label" className="block font-medium uppercase !text-black opacity-70 text-left">Volume</Typography>
                  <Typography variant="body" className="text-base !text-black opacity-90 text-left">{product.information.volume}</Typography>
                </div>
                <div className="flex flex-col gap-1">
                  <Typography variant="label" className="block font-medium uppercase !text-black opacity-70 text-left">Composição</Typography>
                  <Typography variant="body" className="text-base italic !text-black opacity-90 text-left">{product.information.compositionINCI}</Typography>
                  <Typography variant="body" className="text-base mt-1 !text-black opacity-90 text-left">{product.information.compositionPT}</Typography>
                </div>
              </div>

              <hr className="w-full border-black/10 my-8" />

              {/* Modo de Uso */}
              <div className="flex flex-col w-full text-left">
                <Typography variant="h3" className="mb-4 !text-black text-left">
                  Modo de Uso
                </Typography>
                <Typography variant="body" className="text-base !text-black opacity-90 leading-relaxed text-left">
                  {product.information.usage}
                </Typography>
              </div>

              <hr className="w-full border-black/10 my-8" />

              {/* Precauções */}
              <div className="flex flex-col w-full text-left">
                <Typography variant="h3" className="mb-4 !text-black text-left">
                  Precauções
                </Typography>
                <Typography variant="body" className="text-base !text-black opacity-90 leading-relaxed text-left">
                  {product.information.precautions}
                </Typography>
              </div>

            </div>
          </RoughCard>
        </div>
      </div>

      <Footer />
    </main>
  );
}
