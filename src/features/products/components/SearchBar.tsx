"use client";

import React, { useState } from 'react';
import { Search } from 'lucide-react';
import { motion } from 'framer-motion';

interface SearchBarProps {
  onSearch: (query: string) => void;
  placeholder?: string;
}

export function SearchBar({ onSearch, placeholder = "Pesquisar produtos, aromas, categorias..." }: SearchBarProps) {
  const [query, setQuery] = useState("");

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      onSearch(query);
    }
  };

  const handleIconClick = () => {
    onSearch(query);
  };

  return (
    <motion.div
      className="relative w-full max-w-3xl group"
      initial={{ opacity: 0, y: -10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
    >
      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
        <Search className="h-5 w-5 text-on-surface opacity-50 group-focus-within:opacity-100 transition-opacity" />
      </div>
      <input
        type="text"
        className="block w-full pl-10 pr-12 py-3 md:py-4 bg-surface-container/60 rounded-full text-white placeholder:text-white/80 focus:outline-none focus:ring-2 focus:ring-secondary-container focus:border-transparent transition-all backdrop-blur-sm"
        placeholder={placeholder}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          // Clearing the field restores the full list without needing a submit.
          if (e.target.value.trim() === "") onSearch("");
        }}
        onKeyDown={handleKeyDown}
      />
      <button
        className="absolute inset-y-0 right-0 pr-4 flex items-center cursor-pointer opacity-70 hover:opacity-100 transition-opacity"
        onClick={handleIconClick}
        aria-label="Pesquisar"
      >
        <span className="bg-secondary-container/50 p-1.5 rounded-full">
          <Search className="h-4 w-4 text-white" />
        </span>
      </button>
    </motion.div>
  );
}
