"use client";

import React, { useState } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { Product } from '../data/mockProducts';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';

interface ProductCardProps {
  product: Product;
}

export function ProductCard({ product }: ProductCardProps) {
  const [isHovered, setIsHovered] = useState(false);
  const isOutOfStock = product.stock === 0;

  const formatPrice = (price: number) => {
    return price.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  };

  return (
    <div
      className={`group flex flex-col gap-4 relative w-full transition-opacity duration-300 ${isOutOfStock ? 'opacity-60 grayscale' : ''}`}
      onMouseEnter={() => !isOutOfStock && setIsHovered(true)}
      onMouseLeave={() => !isOutOfStock && setIsHovered(false)}
    >
      <Link href={`/produtos/${product.id}`} className="block relative w-full aspect-[3/4] overflow-hidden rounded-lg bg-surface-container">
        {/* Imagem Estática ou GIF animado */}
        <motion.img
          src={isHovered ? product.media.cardHoverGif : product.media.cardImage}
          alt={product.name}
          className={isOutOfStock ? "object-cover w-full h-full cursor-default" : "object-cover w-full h-full cursor-pointer"}
          initial={{ opacity: 0.8 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.3 }}
        />

        {(isOutOfStock) && (
          <div className="absolute top-0 left-0 w-full h-64 bg-gradient-to-b from-surface-container via-surface-container/40 to-transparent pointer-events-none z-10" />
        )}

        {(product.status === 'PRE_ORDER') && (
          <div className="absolute top-0 left-0 w-full h-64 bg-gradient-to-b from-secondary-container/70 via-secondary-container/40 to-transparent pointer-events-none z-10" />
        )}

        {/* Tags Text */}
        <div className="absolute top-6 left-4 flex flex-col gap-2 z-20">
          {isOutOfStock && (
            <Typography variant="body" color="dark-bg" className='!font-light !text-xl'>
              Esgotado
            </Typography>
          )}
          {!isOutOfStock && product.status === 'PRE_ORDER' && (
            <Typography variant="body" color="dark-bg" className='!font-light !text-xl' >
              Pré-venda
            </Typography>
          )}
        </div>
      </Link>

      <div className="flex flex-col gap-1">
        <Typography variant="label" className="tracking-widest opacity-70 mb-1">
          {product.category}
        </Typography>
        <Typography variant="h2" color="highlight-light-bg" className="text-xl">
          {product.name}
        </Typography>
        <Typography variant="body" className="text-sm opacity-80 mb-2">
          {product.attributes.aromas.join(' • ')}
        </Typography>

        <div className="flex justyfy-start items-end gap-3 mt-1">
          <Typography variant="body" className="font-bold !text-2xl">
            R$ {formatPrice(product.pricing.finalPrice)}
          </Typography>
          {product.pricing.isDiscounted && (
            <div className='flex flex-row justify-center items-end gap-2'>


              <Typography variant="body" className="line-through text-sm opacity-50">
                R$ {formatPrice(product.pricing.basePrice)}
              </Typography>
              <div className="flex items-center justify-center bg-green-100 px-2 py-0.5 rounded w-fit mb-1">
                <Typography variant="label" className="text-green-800  text-xs font-bold">
                  {product.pricing.discountPercentage}% OFF
                </Typography>
              </div>


            </div>
          )}
        </div>
        <Typography variant="label" className="text-xs text-left ">
          {isOutOfStock ? 'Mais unidades em breve' : `Restam ${product.stock} unidades`}
        </Typography>

        <div className="mt-4 flex flex-col gap-2">
          <Button
            className="w-full"
            variant={isOutOfStock ? "disabled" : "default"}
            disabled={isOutOfStock}
          >
            {isOutOfStock ? 'Indisponível' : 'Conhecer o produto'}
          </Button>
        </div>
      </div>
    </div>
  );
}
