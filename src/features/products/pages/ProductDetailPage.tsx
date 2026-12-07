"use client";

import React, { useState, useEffect, useCallback, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { SafeViewTransition } from '@/reusable/motion/SafeViewTransition';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { RoughCard } from '@/reusable/ui/RoughCard';
import Image from 'next/image';
import type { StorefrontProductDetail } from '../hooks/useProducts';
import { ShoppingCart, ChevronLeft, ChevronRight } from 'lucide-react';
import { useCartStore } from '@/store/useCartStore';
import { useCartReservations } from '@/features/checkout/hooks/useCartReservations';
import { capToGrant } from '@/features/checkout/lib/reservationCap';
import { atProductLimit } from '@/features/checkout/lib/productLimit';
import { ProductLimitNotice } from '@/features/checkout/components/ProductLimitNotice';
import { useAsyncGuard } from '@/reusable/hooks/useAsyncGuard';
import { appToast as toast } from '@/lib/toast';

/** Shows the volume as "<number> ml"; free text without a number is shown as is. */
export function formatVolumeMl(volume: string): string {
  const amount = volume.match(/\d+(?:[.,]\d+)?/);
  return amount ? `${amount[0]} ml` : volume;
}

/** Tracks Tailwind's `lg` (1024px) breakpoint so only the visible gallery mounts a named ViewTransition. */
function useIsDesktop(): boolean {
  return useSyncExternalStore(
    (onStoreChange) => {
      if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {};
      const mql = window.matchMedia('(min-width: 1024px)');
      mql.addEventListener('change', onStoreChange);
      return () => mql.removeEventListener('change', onStoreChange);
    },
    () => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia('(min-width: 1024px)').matches : false),
    () => false,
  );
}

export function ProductDetailPage({ product }: { product: StorefrontProductDetail }) {
  const router = useRouter();
  const isDesktop = useIsDesktop();
  const [currentImageIndex, setCurrentImageIndex] = useState(0);
  const [lastInteractionTime, setLastInteractionTime] = useState<number>(0);

  const galleryImages = product.media.galleryImages.length > 0
    ? product.media.galleryImages
    : [product.media.cardImage].filter((src): src is string => Boolean(src));

  const handleNextImage = useCallback(() => {
    setCurrentImageIndex((prev) => (prev >= galleryImages.length - 1 ? 0 : prev + 1));
  }, [galleryImages.length]);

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

  const isOutOfStock = product.saleState === 'OUT_OF_STOCK';
  const isPreSale = product.saleState === 'PRE_SALE';

  const formatPrice = (price: number) => {
    return price.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  };

  const { addItem, updateQuantity, openCartDrawer, items } = useCartStore();
  const { reserve } = useCartReservations();
  const { pending: isReserving, run: runReservation } = useAsyncGuard();
  // Units of this product already in the cart: shown on the add button, and the limit gate.
  const inCart = items.find((i) => i.productId === product.id)?.quantity ?? 0;
  const atLimit = atProductLimit(inCart);

  /**
   * Reserve one more unit before it lands in the cart, capping the stored
   * quantity at what the server actually granted (spec: cart quantity cannot
   * exceed the granted amount).
   */
  const reserveOneMore = async (): Promise<'full' | 'partial' | 'none'> => {
    const existing = items.find((i) => i.productId === product.id)?.quantity ?? 0;
    // At the limit nothing is added: ask for the current quantity so the hold is refreshed, not refused.
    const desired = atProductLimit(existing) ? existing : existing + 1;
    const line = {
      productId: product.id,
      slug: product.slug,
      name: product.name,
      price: product.pricing?.finalPrice ?? 0,
      // C4: the cart line falls back to the card image, then to a placeholder (empty string).
      image: galleryImages[0] ?? product.media.cardImage ?? '',
      category: product.category,
    };
    try {
      const { granted, limitReached } = await reserve({ productId: product.id, quantity: desired });
      const { nextQuantity, outcome, message, limitReached: cutByLimit } = capToGrant({ existing, desired, granted, limitReached });
      if (outcome === 'full') {
        if (desired > existing) addItem({ ...line, quantity: 1 });
        return 'full';
      }
      if (cutByLimit) toast.productLimit();
      else if (message) toast.error(message);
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

  // Single-fire: a double-tap while the reservation request or transition is in
  // flight is a no-op, so it can't issue a second reserve or add the unit twice.
  const handleBuyNow = () =>
    runReservation(async () => {
      // At the limit nothing is added, but the hold on what the cart already has is refreshed before going on.
      const outcome = await reserveOneMore();
      if (outcome !== 'none') {
        router.push('/carrinho', { transitionTypes: ['forward'] });
      }
    });

  const handleAddToCart = () => {
    // Marked unavailable, not disabled: the tap answers with the reason instead of staying silent.
    if (atLimit) {
      toast.productLimit();
      return;
    }
    return runReservation(async () => {
      const outcome = await reserveOneMore();
      if (outcome === 'full') {
        toast.success('Produto adicionado ao carrinho!');
        openCartDrawer();
      }
    });
  };

  return (
    <main className="min-h-screen flex flex-col">
      <div className="flex-1 flex flex-col pb-[10vh] pt-[23vh] px-page-margin gap-8">

        {/* Top Section: Gallery + Main Info */}
        <div className="flex flex-col lg:flex-row gap-8 items-stretch">

          {/* Desktop Left Gallery (60%) - Hidden on Mobile */}
          <div className="hidden lg:block w-full lg:w-[60%]">
            <div className="grid grid-cols-2 grid-rows-3 gap-4 h-full">
              {galleryImages.slice(0, 6).map((img, idx) => {
                const tile = (
                  <div className="relative w-full h-full bg-surface-container overflow-hidden rounded-xl shadow-md min-h-0">
                    <Image src={img} alt={`${product.name} - imagem ${idx + 1}`} fill className="object-cover" unoptimized />
                  </div>
                );
                return idx === 0 && isDesktop ? (
                  <SafeViewTransition key={idx} name={`product-${product.id}`} share="ec-vt-morph" default="none">
                    {tile}
                  </SafeViewTransition>
                ) : (
                  <React.Fragment key={idx}>{tile}</React.Fragment>
                );
              })}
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
                      backgroundImage: "url('/images/cloth_tile_texture.webp')",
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
                  <Typography as="h1" variant="h1" color="highlight-light-bg">
                    {product.name}
                  </Typography>
                  <Typography variant="body" className="text-sm font-medium opacity-80 mt-0 !text-black">
                    {product.aromaNotesJson.map((a) => a.name).join(' • ')}
                  </Typography>
                  <div className='w-fit flex flex-col bg-secondary-container/30 p-2 rounded-sm mt-2'>
                    <Typography variant="label" className="!text-xs">
                      {isOutOfStock ? 'Mais unidades em breve' : `Restam ${product.availableQuantity ?? 0} unidades`}
                    </Typography>
                  </div>

                  {galleryImages.length > 0 && (
                    <div className="relative w-full aspect-[4/5] mt-6 mb-2">
                      <div className="absolute inset-0 overflow-hidden rounded-xl">
                        <div className="absolute top-0 bottom-0 left-[-8px] right-[-8px] flex flex-nowrap">
                          {galleryImages.map((img, idx) => {
                            const slide = (
                              <div className="w-full h-full rounded-xl overflow-hidden shadow-md bg-surface-container relative">
                                <Image src={img} alt={`${product.name} - imagem ${idx + 1}`} fill className="object-cover pointer-events-none" unoptimized />
                              </div>
                            );
                            return (
                              <div
                                key={idx}
                                className="w-full h-full flex-none px-2 transition-transform duration-500 ease-in-out"
                                style={{ transform: `translateX(-${currentImageIndex * 100}%)` }}
                              >
                                {idx === 0 && !isDesktop ? (
                                  <SafeViewTransition name={`product-${product.id}`} share="ec-vt-morph" default="none">
                                    {slide}
                                  </SafeViewTransition>
                                ) : (
                                  slide
                                )}
                              </div>
                            );
                          })}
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
                      {currentImageIndex < galleryImages.length - 1 && (
                        <button
                          onClick={() => { handleInteraction(); handleNextImage(); }}
                          className="absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center rounded-full bg-white/70 backdrop-blur-md shadow-sm text-black hover:bg-white transition-colors z-20"
                          aria-label="Próxima imagem"
                        >
                          <ChevronRight className="w-6 h-6 mr-[-2px]" />
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* --- DESKTOP ONLY: Header --- */}
                <div className="hidden lg:flex flex-col">
                  <Typography variant="label" className="tracking-widest opacity-70 mb-2 !text-black">
                    {product.category}
                  </Typography>
                  <Typography as="h1" variant="h1" color="highlight-light-bg" className="2xl:!text-6xl">
                    {product.name}
                  </Typography>
                  <Typography variant="body" className="text-sm font-medium opacity-80 !text-black">
                    {product.aromaNotesJson.map((a) => a.name).join(' • ')}
                  </Typography>
                  <div className='w-fit flex flex-col bg-secondary-container/30 p-2 rounded-sm mt-4'>
                    <Typography variant="label">
                      {isOutOfStock ? 'Mais unidades em breve' : `Restam ${product.availableQuantity ?? 0} unidades`}
                    </Typography>
                  </div>
                </div>


                {/* General Info & Price */}
                <Typography variant="body" className="leading-relaxed opacity-90 mt-2 lg:mt-6 !text-black text-left">
                  {product.description}
                </Typography>

                {product.pricing && (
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
                        <Typography variant="label" className="text-green-800  text-xs 2xl:text-base font-bold">
                          {product.pricing.discountPercentage}% OFF
                        </Typography>

                        {/* The strike-through marks the old price; dimming it with opacity failed WCAG contrast. */}
                        <Typography variant="body" className="line-through text-sm 2xl:text-lg text-umber">
                          R$ {formatPrice(product.pricing.basePrice)}
                        </Typography>
                      </div>
                    )}
                  </div>
                )}

                {isPreSale && (
                  <Typography variant="label" className="text-secondary-container font-bold mt-2">
                    Pré-venda
                  </Typography>
                )}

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
                      className="flex-1 aria-disabled:opacity-80 aria-disabled:hover:bg-white/5 aria-disabled:hover:text-inherit"
                      disabled={isOutOfStock}
                      aria-disabled={atLimit || undefined}
                      isLoading={isReserving}
                      onClick={handleAddToCart}
                    >
                      <ShoppingCart className="w-5 h-5 shrink-0" />
                      <span className="flex flex-col items-center whitespace-normal text-center leading-tight">
                        {atLimit ? 'Limite atingido' : 'Adicionar ao carrinho'}
                        {inCart > 0 && !atLimit && <span className="text-xs font-normal">{inCart} no carrinho</span>}
                      </span>
                    </Button>
                  </div>
                  {atLimit && !isOutOfStock && <ProductLimitNotice tone="light" className="mt-2" />}
                </div>

                <hr className="w-full border-black/10 my-8" />
                <div className="flex flex-col w-full text-left">
                  <Typography variant="h4" className="mb-6 !text-black text-left">
                    Notas de aroma
                  </Typography>
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-12 gap-y-6 text-left w-full mt-2">
                    {product.aromaNotesJson.map((note) => (
                      <div key={note.name} className="flex flex-col">
                        <Typography variant="body" color="highlight-light-bg" className="font-bold text-lg">{note.name}</Typography>
                        <Typography variant="body" className="!text-black opacity-90">{note.description}</Typography>
                      </div>
                    ))}
                  </div>
                </div>

                <hr className="w-full border-black/10 my-8" />
                <div className="flex flex-col w-full text-left">
                  <Typography variant="h4" className="mb-6 !text-black text-left">
                    Ritual
                  </Typography>
                  <Typography variant="body" className="text-base mb-6 !text-black opacity-90 text-left">
                    {product.ritualPrePhrase}
                  </Typography>
                  <Typography variant="h4" color="highlight-light-bg" className="font-body leading-tight mb-6 text-left">
                    {product.ritualPhrase}
                  </Typography>
                  <Typography variant="body" className="text-base leading-relaxed !text-black opacity-90 text-left">
                    {product.ritualComplementaryText}
                  </Typography>
                </div>

                {/* MOBILE ONLY: Content, Usage, Precautions */}
                <div className="lg:hidden flex flex-col w-full">
                  <hr className="w-full border-black/10 my-8" />
                  <div className="flex flex-col w-full text-left">
                    <Typography variant="h4" className="mb-4 !text-black text-left">
                      Conteúdo
                    </Typography>
                    <div className="flex flex-col gap-1 mb-4">
                      <Typography variant="label" className="block font-medium uppercase !text-black opacity-70 text-left">Volume</Typography>
                      <Typography variant="body" className="text-base !text-black opacity-90 text-left">{formatVolumeMl(product.volume)}</Typography>
                    </div>
                    <div className="flex flex-col gap-1 mb-4">
                      <Typography variant="label" className="block font-medium uppercase !text-black opacity-70 text-left">Composição (PT)</Typography>
                      <Typography variant="body" className="text-base !text-black opacity-90 text-left">{product.ingredients}</Typography>
                    </div>
                    <div className="flex flex-col gap-1">
                      <Typography variant="label" className="block font-medium uppercase !text-black opacity-70 text-left">Composição (INCI)</Typography>
                      <Typography variant="body" className="text-base italic !text-black opacity-90 text-left">{product.compositionInci}</Typography>
                    </div>
                  </div>

                  <hr className="w-full border-black/10 my-8" />
                  <div className="flex flex-col w-full text-left">
                    <Typography variant="h4" className="mb-4 !text-black text-left">
                      Modo de Uso
                    </Typography>
                    <Typography variant="body" className="text-base !text-black opacity-90 leading-relaxed text-left">
                      {product.ritualGuidance}
                    </Typography>
                  </div>

                  <hr className="w-full border-black/10 my-8" />
                  <div className="flex flex-col w-full text-left">
                    <Typography variant="h4" className="mb-4 !text-black text-left">
                      Precauções
                    </Typography>
                    <Typography variant="body" className="text-base !text-black opacity-90 leading-relaxed text-left">
                      {product.precautions}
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
                    backgroundImage: "url('/images/cloth_tile_texture.webp')",
                    backgroundRepeat: "repeat",
                    backgroundSize: "600px"
                  }}
                />
                <div className="absolute inset-0 z-0 pointer-events-none bg-gradient-to-b from-transparent via-transparent to-transparent mix-color-multiply h-[40%]" />
              </>
            }>
            <div className="z-20 grid grid-cols-1 lg:grid-cols-3 gap-12 w-full h-full">
              {/* Conteúdo */}
              <div className="flex flex-col w-full text-left">
                <Typography variant="h4" className="mb-4 !text-black text-left">
                  Conteúdo
                </Typography>
                <div className="flex flex-col gap-1 mb-4">
                  <Typography variant="label" className="block font-medium uppercase !text-black opacity-70 text-left">Volume</Typography>
                  <Typography variant="body" className="text-base !text-black opacity-90 text-left">{formatVolumeMl(product.volume)}</Typography>
                </div>
                <div className="flex flex-col gap-1 mb-4">
                  <Typography variant="label" className="block font-medium uppercase !text-black opacity-70 text-left">Composição (PT)</Typography>
                  <Typography variant="body" className="text-base !text-black opacity-90 text-left">{product.ingredients}</Typography>
                </div>
                <div className="flex flex-col gap-1">
                  <Typography variant="label" className="block font-medium uppercase !text-black opacity-70 text-left">Composição (INCI)</Typography>
                  <Typography variant="body" className="text-base italic !text-black opacity-90 text-left">{product.compositionInci}</Typography>
                </div>
              </div>

              {/* Modo de Uso */}
              <div className="flex flex-col w-full text-left">
                <Typography variant="h4" className="mb-4 !text-black text-left">
                  Modo de Uso
                </Typography>
                <Typography variant="body" className="text-base !text-black opacity-90 leading-relaxed text-left">
                  {product.ritualGuidance}
                </Typography>
              </div>

              {/* Precauções */}
              <div className="flex flex-col w-full text-left">
                <Typography variant="h4" className="mb-4 !text-black text-left">
                  Precauções
                </Typography>
                <Typography variant="body" className="text-base !text-black opacity-90 leading-relaxed text-left">
                  {product.precautions}
                </Typography>
              </div>
            </div>
          </RoughCard>
        </div>
      </div>
    </main>
  );
}
