"use client";

import React from 'react';
import { Typography } from '@/reusable/ui/typography';

interface ProductsSidebarProps {
  categories: string[];
  selectedCategory: string | null;
  onSelectCategory: (category: string | null) => void;
}

export function ProductsSidebar({ categories, selectedCategory, onSelectCategory }: ProductsSidebarProps) {
  return (
    <aside className="w-full md:w-[20%] flex flex-col gap-6 px-12 bg-gradient-to-r from-surface-container via-surface-container/60 to-transparent pt-[23vh]">
      <Typography variant="h4" color="dark-bg" className="tracking-wide">
        Categorias
      </Typography>

      <div className="flex flex-col gap-3">

        {categories.map(category => (
          <button
            key={category}
            onClick={() => onSelectCategory(category)}
            className={`text-left px-4 py-2 rounded-lg transition-all cursor-pointer w-fit ${selectedCategory === category
              ? 'bg-secondary-container/80 font-bold'
              : 'hover:bg-secondary-container/30'
              }`}
          >
            <Typography variant="body" color="dark-bg">{category}</Typography>
          </button>
        ))}

        <button
          onClick={() => onSelectCategory(null)}
          className={`text-left px-4 py-2 rounded-lg transition-all cursor-pointer w-fit ${selectedCategory === null
            ? 'bg-secondary-container/80 font-bold'
            : 'hover:bg-secondary-container/30'
            }`}
        >
          <Typography variant="body" color="dark-bg">Todas as categorias</Typography>
        </button>
      </div>
    </aside>
  );
}
