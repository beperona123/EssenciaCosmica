"use client";

import React, { useState, useMemo } from 'react';
import { PublicHeader } from '@/reusable/layout/PublicHeader';
import { Footer } from '@/reusable/layout/Footer';
import { Typography } from '@/reusable/ui/typography';
import { mockProducts } from '../data/mockProducts';
import { SearchBar } from '../components/SearchBar';
import { ProductsSidebar } from '../components/ProductsSidebar';
import { ProductCard } from '../components/ProductCard';

export function ProductsPage() {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);

  const categories = useMemo(() => {
    const cats = new Set(mockProducts.map(p => p.category));
    return Array.from(cats);
  }, []);

  const filteredProducts = useMemo(() => {
    let filtered = mockProducts;

    if (selectedCategory) {
      filtered = filtered.filter(p => p.category === selectedCategory);
    }

    if (searchQuery.trim() !== "") {
      const q = searchQuery.toLowerCase();
      filtered = filtered.filter(p => {
        const matchName = p.name.toLowerCase().includes(q);
        const matchCategory = p.category.toLowerCase().includes(q);
        const matchAromas = p.attributes.aromas.some(aroma => aroma.toLowerCase().includes(q));
        const matchSensory = Object.values(p.information.sensoryExperience).some(desc => desc.toLowerCase().includes(q));

        return matchName || matchCategory || matchAromas || matchSensory;
      });
    }

    return filtered;
  }, [searchQuery, selectedCategory]);

  return (
    <main className="min-h-screen flex flex-col bg-background text-on-surface">
      <PublicHeader
        animateIntro={false}
      />

      <div className="flex-1 flex flex-col md:flex-row">
        {/* Sidebar */}
        <ProductsSidebar
          categories={categories}
          selectedCategory={selectedCategory}
          onSelectCategory={setSelectedCategory}
        />

        {/* Main Content */}
        <div className="flex-1 px-6 md:px-12 pb-[10vh] flex flex-col gap-10 pt-[23vh]">
          <div className="mb-12 flex flex-col items-center justify-center w-full gap-8">
            <Typography variant="h2" className="tracking-widest">
              Produtos
            </Typography>
            <SearchBar onSearch={setSearchQuery} />
          </div>

          {filteredProducts.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center py-20 opacity-60">
              <Typography variant="h3">Nenhum produto encontrado.</Typography>
              <Typography variant="body" className="mt-2">Tente buscar por outro aroma ou categoria.</Typography>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-8">
              {filteredProducts.map(product => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
          )}
        </div>
      </div>

    </main>
  );
}
