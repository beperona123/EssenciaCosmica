"use client";

import React, { useState } from 'react';
import { Typography } from '@/reusable/ui/typography';
import { ChevronDown, Check } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

interface ProductsSidebarProps {
  categories: string[];
  selectedCategories: string[];
  onSelectCategory: (categories: string[]) => void;
}

export function ProductsSidebar({ categories, selectedCategories, onSelectCategory }: ProductsSidebarProps) {
  const [isExpanded, setIsExpanded] = useState(true);

  const isAllSelected = selectedCategories.length === 0;

  const toggleCategory = (category: string) => {
    const current = selectedCategories.includes('NONE') ? [] : selectedCategories;

    if (current.includes(category)) {
      const next = current.filter(c => c !== category);
      onSelectCategory(next.length === 0 ? ['NONE'] : next);
    } else {
      onSelectCategory([...current, category]);
    }
  };

  const handleAllCategories = () => {
    if (isAllSelected) {
      onSelectCategory(['NONE']);
    } else {
      onSelectCategory([]);
    }
  };

  return (
    <aside className="hidden lg:block lg:w-[200px] 2xl:w-[350px] shrink-0 flex flex-col gap-4 px-4 2xl:px-8 py-12 border-b md:border-b-0 md:border-r border-outline/10">
      <button
        className="flex items-center justify-between w-full cursor-pointer hover:bg-black/5 py-2 px-2 2xl:pl-2 rounded-lg transition-all w-full"
        onClick={() => setIsExpanded(!isExpanded)}
      >
        <Typography variant="body" className="text-left tracking-wide text-xl md:text-xl font-medium text-black w-full ">
          Categorias
        </Typography>
        <motion.div
          animate={{ rotate: isExpanded ? 180 : 0 }}
          transition={{ duration: 0.3 }}
        >
          <ChevronDown className="w-5 h-5 opacity-70 text-black" />
        </motion.div>
      </button>

      <AnimatePresence>
        {isExpanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.3 }}
            className="flex flex-col gap-2 overflow-hidden"
          >
            <button
              type="button"
              role="checkbox"
              aria-checked={isAllSelected}
              onClick={handleAllCategories}
              className="flex items-center gap-3 px-2 py-2 cursor-pointer transition-all w-fit text-left"
            >
              <div className={`flex items-center justify-center w-6 h-6 rounded shrink-0 border border-black/10 ${isAllSelected ? 'bg-secondary-container' : 'bg-white'}`}>
                {isAllSelected && <Check className="w-4 h-4 text-white" strokeWidth={3} />}
              </div>
              <Typography variant="body" as="span" className="text-sm text-black">
                Todas as categorias
              </Typography>
            </button>

            {categories.map(category => {
              const isSelected = selectedCategories.includes(category);
              return (
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={isSelected}
                  key={category}
                  onClick={() => toggleCategory(category)}
                  className="flex items-center gap-3 px-2 py-2 cursor-pointer transition-all w-fit text-left"
                >
                  <div className={`flex items-center justify-center w-6 h-6 rounded shrink-0 border border-black/10 ${isSelected ? 'bg-secondary-container' : 'bg-white'}`}>
                    {isSelected && <Check className="w-4 h-4 text-white" strokeWidth={3} />}
                  </div>
                  <Typography variant="body" as="span" className="text-sm text-black">
                    {category}
                  </Typography>
                </button>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>
    </aside>
  );
}
