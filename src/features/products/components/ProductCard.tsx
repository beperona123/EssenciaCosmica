"use client";

import React, { useState } from 'react';
import { TransitionLink } from '@/reusable/ui/TransitionLink';
import { useOptionalTransition } from '@/reusable/providers/TransitionProvider';
import { motion } from 'framer-motion';
import { ProductImagePlaceholder } from '@/reusable/ui/ProductImagePlaceholder';
import type { StorefrontProduct } from '../hooks/useProducts';
import { Typography } from '@/reusable/ui/typography';
import { buttonVariants } from '@/reusable/ui/button';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { productHref } from '@/features/products/lib/productHref';

interface ProductCardProps {
  product: StorefrontProduct;
}

export function ProductCard({ product }: ProductCardProps) {
  const [isHovered, setIsHovered] = useState(false);
  const transition = useOptionalTransition();
  const detailHref = productHref(product);
  const isOpening = transition?.pendingHref === detailHref;
  const isOutOfStock = product.saleState === 'OUT_OF_STOCK';
  const isPreSale = product.saleState === 'PRE_SALE';

  const formatPrice = (price: number) => {
    return price.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  };

  return (
    <div
      className={`group flex flex-col lg:flex-row gap-6 lg:gap-16 items-start justify-start relative w-full transition-opacity duration-300 `}
      onMouseEnter={() => !isOutOfStock && setIsHovered(true)}
      onMouseLeave={() => !isOutOfStock && setIsHovered(false)}
    >
      <TransitionLink href={detailHref} className="block relative w-full lg:w-[55%] shrink-0 aspect-[16/9] overflow-hidden rounded-lg bg-surface-container">
        {/* Imagem Estática ou GIF animado */}
        {product.media.cardImage ? (
            <motion.img
            // U-09: hover plays the GIF only when there is one; otherwise the card image stays.
            src={(isHovered && product.media.cardHoverGif ? product.media.cardHoverGif : product.media.cardImage) ?? undefined}
            alt={product.name}
            className={isOutOfStock ? "object-cover w-full h-full cursor-default" : "object-cover w-full h-full cursor-pointer"}
            initial={{ opacity: 0.8 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.3 }}
          />
        ) : (
          <ProductImagePlaceholder label={product.name} className="w-full h-full" />
        )}

        {(isOutOfStock) && (
          <div className="absolute top-0 left-0 w-full h-full bg-gray-600/50 mix-blend-darken pointer-events-none z-10" />
        )}

        {isPreSale && (
          <div className="absolute top-0 left-0 w-full h-64 bg-gradient-to-b from-secondary-container/70 via-secondary-container/40 to-transparent pointer-events-none z-10" />
        )}

        {/* Tags Text */}
        <div className="absolute top-6 left-4 flex flex-col gap-2 z-20 2xl:top-10 2xl:left-8">
          {isOutOfStock && (
            <Typography variant="body" color="dark-bg" className='!font-light !text-xl 2xl:!text-4xl'>
              Esgotado
            </Typography>
          )}
          {isPreSale && (
            <Typography variant="body" color="dark-bg" className='!font-light !text-xl 2xl:!text-4xl' >
              Pré-venda
            </Typography>
          )}
        </div>
      </TransitionLink>

      <div className="flex flex-col min-[550px]:max-lg:flex-row min-[550px]:max-lg:items-end lg:flex-col h-full justify-end gap-1 w-full lg:w-fit">
        <div className='flex flex-col min-[550px]:max-lg:w-[70%] lg:w-fit justify-end mb-2'>
          <Typography variant="label" className="tracking-widest opacity-70 mb-1 2xl:text-lg 2xl:mb-3">
            {product.category}
          </Typography>
          {/* U-18: the name opens the product, like the image. */}
          <TransitionLink href={detailHref} className="w-fit hover:underline underline-offset-4">
            <Typography variant="h2" color="highlight-light-bg" className="text-3xl md:text-4xl 2xl:text-6xl">
              {product.name}
            </Typography>
          </TransitionLink>
          <Typography variant="body" className="text-body 2xl:text-2xl opacity-80 min-[550px]:max-lg:mb-0">
            {product.aromaNotesJson.map((a) => a.name).join(' • ')}
          </Typography>
          <div className='w-fit flex flex-col bg-secondary-container/30 p-2 rounded-sm mt-2'>
            <Typography variant="label" className="!text-xs lg:!text-md">
              {isOutOfStock ? 'Mais unidades em breve' : `Restam ${product.availableQuantity ?? 0} unidades`}
            </Typography>
          </div>
        </div>

        <div className="flex flex-col gap-2 w-full mt-3">
          {product.pricing && (
            <div className="flex justyfy-start items-end gap-3">
              <div className='flex flex-row items-end justify-start gap-1'>
                <Typography variant="body" className="font-medium !text-2xl 2xl:!text-4xl !text-black">
                  R$ {formatPrice(product.pricing.finalPrice)}
                </Typography>
                <Typography variant="body" className="font-medium !text-lg !text-black text-right">
                  no Pix
                </Typography>
              </div>

              {product.pricing.isDiscounted && (
                <div className='flex flex-col justify-end items-start w-fit'>
                  <Typography variant="label" className="text-green-800  !text-xs 2xl:!text-base font-bold">
                    {product.pricing.discountPercentage}% OFF
                  </Typography>

                  {/* The strike-through marks the old price; dimming it with opacity failed WCAG contrast. */}
                  <Typography variant="body" className="line-through !text-sm 2xl:!text-lg text-umber">
                    R$ {formatPrice(product.pricing.basePrice)}
                  </Typography>
                </div>
              )}
            </div>
          )}
          {/* U-12/U-08: the CTA is the link itself (no <button> inside <a>); an
              out-of-stock card shows "Indisponível" as plain text, not a link. */}
          {isOutOfStock ? (
            <div aria-disabled="true" className={cn(buttonVariants({ variant: 'disabled', size: 'lg' }), 'w-full mt-2')}>
              Indisponível
            </div>
          ) : (
            <TransitionLink
              href={detailHref}
              aria-busy={isOpening || undefined}
              className={cn(buttonVariants({ variant: 'main', size: 'lg' }), 'w-full mt-2', isOpening && 'relative pointer-events-none')}
            >
              {isOpening && (
                <span className="absolute inset-0 flex items-center justify-center" aria-hidden="true">
                  <Loader2 className="w-5 h-5 animate-spin" />
                </span>
              )}
              Conhecer o produto
            </TransitionLink>
          )}
        </div>
      </div>
    </div>
  );
}
