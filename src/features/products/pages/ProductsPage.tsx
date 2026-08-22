"use client";

import React, { useState, useMemo } from 'react';
import { PublicHeader } from '@/reusable/layout/PublicHeader';
import { Footer } from '@/reusable/layout/Footer';
import { Typography } from '@/reusable/ui/typography';
import { mockProducts } from '../data/mockProducts';
import { SearchBar } from '../components/SearchBar';
import { ProductsSidebar } from '../components/ProductsSidebar';
import { ProductCard } from '../components/ProductCard';
import { motion } from 'framer-motion';

export function ProductsPage() {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);

  const categories = useMemo(() => {
    const cats = new Set(mockProducts.map(p => p.category));
    return Array.from(cats);
  }, []);

  const filteredProducts = useMemo(() => {
    let filtered = mockProducts;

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
        const matchAromas = p.attributes.aromas.some(aroma => aroma.toLowerCase().includes(q));
        const matchSensory = Object.values(p.information.sensoryExperience).some(desc => desc.toLowerCase().includes(q));

        return matchName || matchCategory || matchAromas || matchSensory;
      });
    }

    return filtered;
  }, [searchQuery, selectedCategories]);

  return (
    <main className="min-h-screen flex flex-col">
      <PublicHeader
        animateIntro={false}
      />

      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: "easeOut" }}
        className="flex-1 flex flex-col w-full"
      >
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
            {filteredProducts.length === 0 ? (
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
      </motion.div>
    </main>
  );
}
