"use client";

import React, { useState, useEffect, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { PublicHeader } from '@/reusable/layout/PublicHeader';
import { Footer } from '@/reusable/layout/Footer';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { RoughCard } from '@/reusable/ui/RoughCard';
import Image from 'next/image';
import { mockProducts } from '../data/mockProducts';
import { ShoppingCart, ChevronLeft, ChevronRight } from 'lucide-react';
import { motion } from 'framer-motion';
import { useCartStore } from '@/store/useCartStore';
import { useCartReservations } from '@/features/checkout/hooks/useCartReservations';
import { capToGrant } from '@/features/checkout/lib/reservationCap';
import { useAsyncGuard } from '@/reusable/hooks/useAsyncGuard';
import { TransitionLink as Link } from '@/reusable/ui/TransitionLink';
import { appToast as toast } from '@/lib/toast';

type CatalogProduct = (typeof mockProducts)[number];

/** Not-found state for `/produtos/[id]` with an unknown id. */
function ProductNotFound() {
  return (
    <main className="min-h-screen flex flex-col">
      <PublicHeader animateIntro={false} />
      <div className="flex-1 flex flex-col items-center justify-center gap-6 px-page-margin text-center pt-[23vh] pb-[10vh]">
        <Typography variant="h1" color="light-bg">Produto não encontrado</Typography>
        <Typography variant="body" color="light-bg" className="opacity-70 max-w-md">
          O produto que você procura não existe ou saiu do catálogo.
        </Typography>
        <Link href="/produtos"><Button size="lg">Ver todos os produtos</Button></Link>
      </div>
      <Footer />
    </main>
  );
}

export function ProductDetailPage() {
  const { id } = useParams<{ id: string }>();
  const product = mockProducts.find((p) => p.id === id) ?? null;
  if (!product) return <ProductNotFound />;
  return <ProductDetailView product={product} />;
}

function ProductDetailView({ product }: { product: CatalogProduct }) {
  const router = useRouter();
  const [currentImageIndex, setCurrentImageIndex] = useState(0);
  const [lastInteractionTime, setLastInteractionTime] = useState<number>(0);

  const handleNextImage = useCallback(() => {
    setCurrentImageIndex((prev) => (prev >= product.media.galleryImages.length - 1 ? 0 : prev + 1));
  }, [product.media.galleryImages.length]);

  const handlePrevImage = useCallback(() => {
    setCurrentImageIndex((prev) => (prev <= 0 ? prev : prev - 1));
  }, []);

  const handleInteraction = () => {
    setLastInteractionTime(Date.now());
  };

  useEffect(() => {
    const interval = setInterval(() => {
      const now = Date.now();
      if (lastInteractionTime !== 0 && now - lastInteractionTime < 60000) {
        return;
      }
      handleNextImage();
    }, 10000);
    return () => clearInterval(interval);
  }, [lastInteractionTime, handleNextImage]);

  const isOutOfStock = product.stock === 0;

  const formatPrice = (price: number) => {
    return price.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  };

  const { addItem, updateQuantity, items } = useCartStore();
  const { reserve } = useCartReservations();
  const { pending: isReserving, run: runReservation } = useAsyncGuard();

  /**
   * Reserve one more unit before it lands in the cart, capping the stored
   * quantity at what the server actually granted (spec: cart quantity cannot
   * exceed the granted amount).
   */
  const reserveOneMore = async (): Promise<'full' | 'partial' | 'none'> => {
    const existing = items.find((i) => i.productId === product.id)?.quantity ?? 0;
    const desired = existing + 1;
    const line = {
      productId: product.id,
      name: product.name,
      price: product.pricing.finalPrice,
      image: product.media.galleryImages[0],
      category: product.category,
    };
    try {
      const { granted } = await reserve({ productId: product.id, quantity: desired });
      const { nextQuantity, outcome, message } = capToGrant({ existing, desired, granted });
      if (outcome === 'full') {
        addItem({ ...line, quantity: 1 });
        return 'full';
      }
      if (message) toast.error(message);
      if (nextQuantity > existing) {
        if (existing === 0) addItem({ ...line, quantity: nextQuantity });
        else updateQuantity(product.id, nextQuantity);
      }
      return outcome;
    } catch {
      toast.error('Não foi possível reservar o estoque. Tente novamente.');
      return 'none';
    }
  };

  // Single-fire: a double-tap while the reservation request is in flight is a
  // no-op, so it can't issue a second reserve or add the unit twice.
  const handleBuyNow = () =>
    runReservation(async () => {
      const outcome = await reserveOneMore();
      if (outcome !== 'none') router.push('/carrinho');
    });

  const handleAddToCart = () =>
    runReservation(async () => {
      const outcome = await reserveOneMore();
      if (outcome === 'full') toast.success('Produto adicionado ao carrinho!');
    });

  return (
    <main className="min-h-screen flex flex-col">
      {/* Minimalist Header */}
      <PublicHeader animateIntro={false} />

      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: "easeOut" }}
        className="flex-1 flex flex-col pb-[10vh] pt-[23vh] px-page-margin gap-8"
      >

        {/* Top Section: Gallery + Main Info */}
        <div className="flex flex-col lg:flex-row gap-8 items-stretch">

          {/* Desktop Left Gallery (60%) - Hidden on Mobile */}
          <div className="hidden lg:block w-full lg:w-[60%]">
            <div className="grid grid-cols-2 grid-rows-3 gap-4 h-full">
              {product.media.galleryImages.slice(0, 6).map((img, idx) => (
                <div key={idx} className="relative w-full h-full bg-surface-container overflow-hidden rounded-xl shadow-md min-h-0">
                  <Image src={img} alt={`${product.name} - imagem ${idx + 1}`} fill className="object-cover" unoptimized />
                </div>
              ))}
            </div>
          </div>

          {/* Right Info (40% Desktop, 100% Mobile) - Everything wrapped in RoughCard */}
          <div className="w-full lg:w-[40%] flex flex-col">
            <RoughCard
              containerClassName="w-full h-full"
              noiseScale={30}
              noiseFrequency={0.03}
              className="p-6 lg:p-10 flex flex-col h-full"
              backgroundContent={
                <>
                  {/* Texture Background */}
                  <div
                    className="absolute inset-0 z-0 pointer-events-none opacity-50 "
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
                <div className="flex flex-col lg:hidden">
                  <Typography variant="label" className="tracking-widest opacity-70 mb-1 !text-black">
                    {product.category}
                  </Typography>
                  <Typography variant="h1" color="highlight-light-bg">
                    {product.name}
                  </Typography>
                  <Typography variant="body" className="text-sm font-medium opacity-80 mt-0 !text-black">
                    {product.attributes.aromas.join(' • ')}
                  </Typography>
                  <div className='w-fit flex flex-col bg-secondary-container/30 p-2 rounded-sm mt-2'>
                    <Typography variant="label" className="!text-xs">
                      {isOutOfStock ? 'Mais unidades em breve' : `Restam ${product.stock} unidades`}
                    </Typography>
                  </div>

                  <div className="relative w-full aspect-[4/5] mt-6 mb-2">
                    <div className="absolute inset-0 overflow-hidden rounded-xl">
                      <div className="absolute top-0 bottom-0 left-[-8px] right-[-8px] flex flex-nowrap">
                        {product.media.galleryImages.map((img, idx) => (
                          <div
                            key={idx}
                            className="w-full h-full flex-none px-2 transition-transform duration-500 ease-in-out"
                            style={{ transform: `translateX(-${currentImageIndex * 100}%)` }}
                          >
                            <div className="w-full h-full rounded-xl overflow-hidden shadow-md bg-surface-container relative">
                              <Image src={img} alt={`${product.name} - imagem ${idx + 1}`} fill className="object-cover pointer-events-none" unoptimized />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Left Arrow */}
                    {currentImageIndex > 0 && (
                      <button
                        onClick={() => { handleInteraction(); handlePrevImage(); }}
                        className="absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center rounded-full bg-white/70 backdrop-blur-md shadow-sm text-black hover:bg-white transition-colors z-20"
                        aria-label="Imagem anterior"
                      >
                        <ChevronLeft className="w-6 h-6 ml-[-2px]" />
                      </button>
                    )}

                    {/* Right Arrow */}
                    {currentImageIndex < product.media.galleryImages.length - 1 && (
                      <button
                        onClick={() => { handleInteraction(); handleNextImage(); }}
                        className="absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center rounded-full bg-white/70 backdrop-blur-md shadow-sm text-black hover:bg-white transition-colors z-20"
                        aria-label="Próxima imagem"
                      >
                        <ChevronRight className="w-6 h-6 mr-[-2px]" />
                      </button>
                    )}
                  </div>
                </div>

                {/* --- DESKTOP ONLY: Header --- */}
                <div className="hidden lg:flex flex-col">
                  <Typography variant="label" className="tracking-widest opacity-70 mb-2 !text-black">
                    {product.category}
                  </Typography>
                  <Typography variant="h1" color="highlight-light-bg" className="2xl:!text-6xl">
                    {product.name}
                  </Typography>
                  <Typography variant="body" className="text-sm font-medium opacity-80 !text-black">
                    {product.attributes.aromas.join(' • ')}
                  </Typography>
                  <div className='w-fit flex flex-col bg-secondary-container/30 p-2 rounded-sm mt-4'>
                    <Typography variant="label">
                      {isOutOfStock ? 'Mais unidades em breve' : `Restam ${product.stock} unidades`}
                    </Typography>
                  </div>
                </div>


                {/* General Info & Price */}
                <Typography variant="body" className="leading-relaxed opacity-90 mt-2 lg:mt-6 !text-black text-left">
                  {product.information.description}
                </Typography>

                <div className="flex flex-row justify-start items-end gap-2 2xl:gap-5 mt-4 mb-4 lg:mb-0 w-full">
                  <div className='flex flex-row items-end justify-start gap-1'>
                    <Typography variant="body" className="font-medium !text-3xl lg:!text-2xl 2xl:!text-4xl !text-black">
                      R$ {formatPrice(product.pricing.finalPrice)}
                    </Typography>
                    <Typography variant="body" className="font-medium text-xs !text-black text-right">
                      no Pix
                    </Typography>
                  </div>

                  {product.pricing.isDiscounted && (
                    <div className='flex flex-col justify-end items-start'>
                      <Typography variant="label" className="text-green-700  text-xs 2xl:text-base font-bold">
                        {product.pricing.discountPercentage}% OFF
                      </Typography>

                      <Typography variant="body" className="line-through text-sm 2xl:text-lg opacity-50">
                        R$ {formatPrice(product.pricing.basePrice)}
                      </Typography>
                    </div>
                  )}
                </div>

                {/* Action Buttons */}
                <div className="flex flex-col gap-1 lg:mt-4">
                  <div className="flex flex-col xl:flex-row gap-4 items-stretch">

                    <Button
                      variant={isOutOfStock ? "disabled" : "main"}
                      size="lg"
                      className="flex-1"
                      disabled={isOutOfStock}
                      isLoading={isReserving}
                      onClick={handleBuyNow}
                    >
                      {isOutOfStock ? 'Esgotado' : 'Comprar agora'}
                    </Button>
                    <Button
                      variant="outline"
                      size="lg"
                      className="flex-1"
                      disabled={isOutOfStock}
                      isLoading={isReserving}
                      onClick={handleAddToCart}
                    >
                      <ShoppingCart className="w-5 h-5 shrink-0" />
                      <span className="whitespace-normal text-center leading-tight">
                        Adicionar ao carrinho
                      </span>
                    </Button>
                  </div>
                </div>

                <hr className="w-full border-black/10 my-8" />

                {/* Experiência Sensorial */}
                <div className="flex flex-col w-full text-left">
                  <Typography variant="h4" className="mb-6 !text-black text-left">
                    Experiência Sensorial
                  </Typography>
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-12 gap-y-6 text-left w-full mt-2">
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
                  <Typography variant="h4" className="mb-6 !text-black text-left">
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

                {/* MOBILE ONLY: Content, Usage, Precautions */}
                <div className="lg:hidden flex flex-col w-full">
                  <hr className="w-full border-black/10 my-8" />

                  {/* Conteúdo */}
                  <div className="flex flex-col w-full text-left">
                    <Typography variant="h4" className="mb-4 !text-black text-left">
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
                    <Typography variant="h4" className="mb-4 !text-black text-left">
                      Modo de Uso
                    </Typography>
                    <Typography variant="body" className="text-base !text-black opacity-90 leading-relaxed text-left">
                      {product.information.usage}
                    </Typography>
                  </div>

                  <hr className="w-full border-black/10 my-8" />

                  {/* Precauções */}
                  <div className="flex flex-col w-full text-left">
                    <Typography variant="h4" className="mb-4 !text-black text-left">
                      Precauções
                    </Typography>
                    <Typography variant="body" className="text-base !text-black opacity-90 leading-relaxed text-left">
                      {product.information.precautions}
                    </Typography>
                  </div>
                </div>

              </div>
            </RoughCard>
          </div>
        </div>

        {/* Bottom Info Card (Desktop Only) */}
        <div className="hidden lg:block w-full">
          <RoughCard
            containerClassName="w-full h-full"
            noiseScale={30}
            noiseFrequency={0.03}
            className="p-10"
            backgroundContent={
              <>
                <div
                  className="absolute inset-0 z-0 pointer-events-none opacity-50 "
                  style={{
                    backgroundImage: "url('/images/Cloth_Tile_Texture.png')",
                    backgroundRepeat: "repeat",
                    backgroundSize: "600px"
                  }}
                />
                <div className="absolute inset-0 z-0 pointer-events-none bg-gradient-to-b from-transparent via-transparent to-transparent mix-color-multiply h-[40%]" />
              </>
            }>
            <div className="z-20 grid grid-cols-3 gap-12 w-full h-full">
              {/* Conteúdo */}
              <div className="flex flex-col w-full text-left">
                <Typography variant="h4" className="mb-4 !text-black text-left">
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

              {/* Modo de Uso */}
              <div className="flex flex-col w-full text-left">
                <Typography variant="h4" className="mb-4 !text-black text-left">
                  Modo de Uso
                </Typography>
                <Typography variant="body" className="text-base !text-black opacity-90 leading-relaxed text-left">
                  {product.information.usage}
                </Typography>
              </div>

              {/* Precauções */}
              <div className="flex flex-col w-full text-left">
                <Typography variant="h4" className="mb-4 !text-black text-left">
                  Precauções
                </Typography>
                <Typography variant="body" className="text-base !text-black opacity-90 leading-relaxed text-left">
                  {product.information.precautions}
                </Typography>
              </div>
            </div>
          </RoughCard>
        </div>
      </motion.div>
    </main>
  );
}
