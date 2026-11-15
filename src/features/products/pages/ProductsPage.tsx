"use client";

import React, { useState, useMemo } from 'react';
import { PublicHeader } from '@/reusable/layout/PublicHeader';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { useTransitionReady } from '@/reusable/providers/TransitionProvider';
import type { StorefrontProduct } from '../hooks/useProducts';
import { SearchBar } from '../components/SearchBar';
import { ProductsSidebar } from '../components/ProductsSidebar';
import { ProductCard } from '../components/ProductCard';

export interface ProductsPageProps {
  products: StorefrontProduct[];
  isLoading?: boolean;
  hasError?: boolean;
  onRetry?: () => void;
}

export function ProductsPage({ products, isLoading = false, hasError = false, onRetry }: ProductsPageProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);

  useTransitionReady(!isLoading);

  const categories = useMemo(() => {
    const cats = new Set(products.map(p => p.category));
    return Array.from(cats);
  }, [products]);

  const filteredProducts = useMemo(() => {
    let filtered = products;

    if (selectedCategories.length > 0) {
      if (selectedCategories.includes('NONE')) {
        filtered = [];
      } else {
        filtered = filtered.filter(p => selectedCategories.includes(p.category));
      }
    }

    if (searchQuery.trim() !== "") {
      const q = searchQuery.toLowerCase();
      filtered = filtered.filter(p => {
        const matchName = p.name.toLowerCase().includes(q);
        const matchCategory = p.category.toLowerCase().includes(q);
        const matchAromas = p.aromaNotesJson.some(
          (note) => note.name.toLowerCase().includes(q) || note.description.toLowerCase().includes(q),
        );

        return matchName || matchCategory || matchAromas;
      });
    }

    return filtered;
  }, [products, searchQuery, selectedCategories]);

  return (
    <main className="min-h-screen flex flex-col">
      <PublicHeader
        animateIntro={false}
      />

      <div className="flex-1 flex flex-col w-full">
        {/* Top Header Section */}
        <div className="w-full pt-[20vh] pb-12 flex flex-col items-center justify-center gap-8 px-6">
          <Typography variant="h1" className="tracking-widest">
            Produtos
          </Typography>
          <SearchBar onSearch={setSearchQuery} />
        </div>

        <div className="flex-1 flex flex-col md:flex-row border-t border-outline/10">
          {/* Sidebar */}
          <ProductsSidebar
            categories={categories}
            selectedCategories={selectedCategories}
            onSelectCategory={setSelectedCategories}
          />

          {/* Main Content */}
          <div className="flex-1 px-6 md:px-12 py-12 flex flex-col gap-10">
            {isLoading ? (
              <div role="status" aria-live="polite" className="flex-1 flex flex-col items-center justify-center py-20">
                <Typography variant="h3" color="light-bg">Carregando produtos...</Typography>
              </div>
            ) : hasError ? (
              <div className="flex-1 flex flex-col items-center justify-center py-20 gap-4">
                <Typography variant="h3" color="light-bg">Não foi possível carregar os produtos.</Typography>
                {onRetry && (
                  <Button variant="outline" onClick={onRetry}>
                    Tentar novamente
                  </Button>
                )}
              </div>
            ) : filteredProducts.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center py-20 opacity-60">
                <Typography variant="h3">Nenhum produto encontrado.</Typography>
                <Typography variant="body" className="mt-2">Tente buscar por outro aroma ou categoria.</Typography>
              </div>
            ) : (
              <div className="flex flex-col justify-center gap-16 w-full">
                {filteredProducts.map(product => (
                  <ProductCard key={product.id} product={product} />
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
