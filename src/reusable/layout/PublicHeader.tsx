"use client";

import React, { useState } from 'react';
import Link from 'next/link';
import { ShoppingCart, User } from 'lucide-react';
import { LogoHorizontal } from '@/reusable/brand/LogoHorizontal';
import { LogoIcon } from '@/reusable/brand/LogoIcon';
import { useAuth } from '@/features/auth/providers/AuthProvider';
import { HeaderDropdownWindow, MenuType } from '@/reusable/layout/HeaderDropdownWindow';
import { Typography } from '@/reusable/ui/typography';
import { useStitchedImage } from "@/hooks/useStitchedImage";
import { CanvasRenderer } from "@/reusable/effects/CanvasRenderer";
import { motion } from "framer-motion";

interface NavItem {
  label: string;
  href: string;
}

interface PublicHeaderProps {
  navItems?: NavItem[];
  centerContent?: React.ReactNode;
}

export function PublicHeader({ navItems = [], centerContent, animateIntro = false, isRevealed = true }: PublicHeaderProps & { animateIntro?: boolean, isRevealed?: boolean }) {
  const { isAuthenticated, user } = useAuth();
  const [activeMenu, setActiveMenu] = useState<MenuType>('none');
  const topCanvas = useStitchedImage("/images/Main_Top.png", "/images/Tile_Top.png");

  return (
    <>
      <div className="absolute top-0 left-0 w-full h-screen z-20 pointer-events-none overflow-hidden">
        <CanvasRenderer
          canvas={topCanvas}
          className="w-full h-full object-cover object-top pointer-events-none"
        />
      </div>

      <motion.header
        initial={animateIntro ? { opacity: 0, y: -20 } : false}
        animate={animateIntro ? (isRevealed ? { opacity: 1, y: 0 } : { opacity: 0, y: -20 }) : false}
        transition={{ duration: 0.8, delay: 0.6, ease: "easeOut" }}
        className="absolute top-0 left-0 w-full flex justify-between items-center px-page-margin py-4 z-[60]"
      >
        {/* Left: Logo */}
        <div className="flex justify-start items-center">
          <Link href="/">
            {/* Mobile Logo Icon */}
            <LogoIcon className="block md:hidden w-16 h-16 text-[color:var(--color-logo-color)] hover:text-[color:var(--navbar-hover-color)] transition-colors duration-300 drop-shadow-sm/60" />
            {/* Desktop Vertical Logo */}
            <LogoHorizontal className="hidden md:block w-32 h-auto lg:w-64 text-[color:var(--color-logo-color)] hover:text-[color:var(--navbar-hover-color)] transition-colors duration-300 cursor-pointer drop-shadow-md/60" />
          </Link>
        </div>

        {/* Center: Nav Items or Custom Content */}
        {centerContent ? (
          <div className="hidden md:flex justify-center w-full max-w-2xl px-4">
            {centerContent}
          </div>
        ) : (
          <div className="hidden md:flex justify-center gap-8">
            {navItems.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="font-headline font-normal text-lg lg:text-2xl text-[color:var(--color-text-on-image-dark)] hover:text-[color:var(--navbar-hover-color)] transition-colors tracking-widest cursor-pointer text-shadow-md/60"
              >
                {item.label}
              </Link>
            ))}
          </div>
        )}

        {/* Right: Actions */}
        <div className="z-40 flex justify-end relative items-center">
          <div className="relative flex items-center justify-center">
            {/* Triggers Group */}
            <div className="flex gap-6 lg:gap-10 items-center relative z-20">
              <button
                className="text-[color:var(--color-text-on-image-dark)] hover:text-[color:var(--navbar-hover-color)] transition-colors drop-shadow-sm/60 md:drop-shadow-md/60 cursor-pointer"
                onClick={() => setActiveMenu(activeMenu === 'cart' ? 'none' : 'cart')}
                disabled={activeMenu === 'cart'}
              >
                <ShoppingCart className="w-8 h-8 md:w-6 md:h-6 lg:w-8 lg:h-8" />
              </button>

              <button
                className="flex items-center gap-2 text-[color:var(--color-text-on-image-dark)] hover:text-[color:var(--navbar-hover-color)] transition-colors drop-shadow-sm/60 md:drop-shadow-md/60 cursor-pointer"
                onClick={() => setActiveMenu(activeMenu === 'auth' ? 'none' : 'auth')}
                disabled={activeMenu === 'auth'}
                data-testid="profile-menu-trigger"
              >
                <Typography variant="body" color="inherit" className="hidden md:block font-headline tracking-widest text-lg md:text-xl">
                  {isAuthenticated && user ? user.firstName : 'Bem-vindo(a)'}
                </Typography>
                <User className="w-8 h-8 md:w-6 md:h-6 lg:w-8 lg:h-8" />
              </button>
            </div>

            <HeaderDropdownWindow
              activeMenu={activeMenu}
              onClose={() => setActiveMenu('none')}
            />
          </div>
        </div>
      </motion.header>
    </>
  );
}
