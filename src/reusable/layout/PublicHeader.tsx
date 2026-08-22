"use client";

import React, { useState, useEffect, useRef } from 'react';
import { TransitionLink as Link } from '@/reusable/ui/TransitionLink';
import { ShoppingCart, User } from 'lucide-react';
import { LogoHorizontal } from '@/reusable/brand/LogoHorizontal';
import { LogoIcon } from '@/reusable/brand/LogoIcon';
import { useAuth } from '@/features/auth/providers/AuthProvider';
import { HeaderDropdownWindow, MenuType } from '@/reusable/layout/HeaderDropdownWindow';
import { Typography } from '@/reusable/ui/typography';
import { useStitchedImage } from "@/hooks/useStitchedImage";
import { CanvasRenderer } from "@/reusable/effects/CanvasRenderer";
import { motion } from "framer-motion";
import { usePathname } from 'next/navigation';

function HeaderCanvasBackground() {
  const topCanvas = useStitchedImage("/images/Main_Top.png", "/images/Tile_Top.png");
  return (
    <div className="fixed top-0 left-0 w-full h-screen z-20 pointer-events-none overflow-hidden">
      <CanvasRenderer
        canvas={topCanvas}
        className="w-full h-full object-cover object-top pointer-events-none"
      />
    </div>
  );
}

function HeaderStaticBackground() {
  return (
    <div className="fixed top-0 left-0 w-full h-screen z-20 pointer-events-none flex justify-center overflow-hidden">
      {/* Left Tile */}
      <div
        className="flex-grow h-full"
        style={{
          backgroundImage: "url('/images/Tile_Top.png')",
          backgroundRepeat: "repeat-x",
          backgroundPosition: "right top",
          backgroundSize: "auto 100%"
        }}
      />

      {/* Center Image */}
      <div className="flex-shrink-0 h-full flex justify-center items-start">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/Main_Top.png"
          alt=""
          className="h-full w-auto max-w-none block object-top"
        />
      </div>

      {/* Right Tile */}
      <div
        className="flex-grow h-full"
        style={{
          backgroundImage: "url('/images/Tile_Top.png')",
          backgroundRepeat: "repeat-x",
          backgroundPosition: "left top",
          backgroundSize: "auto 100%"
        }}
      />
    </div>
  );
}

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
  const pathname = usePathname();
  const isHome = pathname === '/';

  const timerRef = useRef<NodeJS.Timeout | null>(null);

  const clearMenuTimer = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
  };

  const startMenuTimer = () => {
    if (typeof window !== 'undefined' && window.innerWidth > 1024) {
      clearMenuTimer();
      timerRef.current = setTimeout(() => {
        setActiveMenu('none');
      }, 20000);
    }
  };

  useEffect(() => {
    return () => clearMenuTimer();
  }, []);

  return (
    <>
      {isHome ? (
        <HeaderCanvasBackground />
      ) : (
        <HeaderStaticBackground />
      )}

      <motion.header
        initial={animateIntro ? { opacity: 0, y: -20 } : false}
        animate={animateIntro ? (isRevealed ? { opacity: 1, y: 0 } : { opacity: 0, y: -20 }) : false}
        transition={{ duration: 0.8, delay: 0.6, ease: "easeOut" }}
        className="fixed top-0 left-0 w-full flex justify-between items-center px-page-margin py-4 z-[60]"
      >
        {/* Left: Logo */}
        <div className="flex justify-start items-center relative z-50">
          <Link href="/">
            {/* Mobile Logo Icon */}
            <LogoIcon className="block md:hidden w-16 h-16 text-[color:var(--color-logo-color)] hover:drop-shadow-[0_0_12px_var(--color-surface)] transition-colors duration-300 drop-shadow-sm/60" />
            {/* Desktop Vertical Logo */}
            <LogoHorizontal className="hidden md:block w-32 h-auto lg:w-64 text-[color:var(--color-logo-color)] hover:drop-shadow-[0_0_12px_var(--color-surface)] transition-colors duration-300 cursor-pointer drop-shadow-md/60" />
          </Link>
        </div>

        {/* Center: Nav Items or Custom Content */}
        {centerContent ? (
          <div className="hidden md:flex justify-center w-full max-w-2xl px-4 relative z-50">
            {centerContent}
          </div>
        ) : (
          <div className="hidden md:flex justify-center gap-8 relative z-50">
            {navItems.map((item) => (
              <Link
                key={item.href}
                href={item.href}
              >
                <Typography color="dark-bg" variant="navLink" >
                  {item.label}
                </Typography>
              </Link>
            ))}
          </div>
        )}

        {/* Right: Actions */}
        <div className="z-40 flex justify-end relative items-center">
          <div className="flex gap-6 lg:gap-10 items-center relative z-40">
            {/* Cart Trigger Group */}
            <div
              className="relative flex items-center justify-center"
              onMouseEnter={() => {
                if (typeof window !== 'undefined' && window.innerWidth > 1024) {
                  clearMenuTimer();
                  setActiveMenu('cart');
                }
              }}
              onMouseLeave={startMenuTimer}
            >
              <button
                className={`relative z-50 text-[color:var(--color-text-on-image-dark)] transition-colors cursor-pointer ${activeMenu === 'cart' ? 'drop-shadow-[0_0_12px_var(--color-surface)]' : 'hover:drop-shadow-[0_0_12px_var(--color-surface)] drop-shadow-sm/60 md:drop-shadow-md/60'}`}
                onClick={() => {
                  if (activeMenu === 'cart') {
                    setActiveMenu('none');
                  } else {
                    setActiveMenu('cart');
                  }
                }}
              >
                <ShoppingCart className="w-8 h-8 md:w-6 md:h-6 lg:w-8 lg:h-8" />
              </button>
              <HeaderDropdownWindow
                activeMenu={activeMenu === 'cart' ? 'cart' : 'none'}
                onClose={() => setActiveMenu('none')}
                onOverlayEnter={startMenuTimer}
              />
            </div>

            {/* Auth Trigger Group */}
            <div
              className="relative flex items-center justify-center"
              onMouseEnter={() => {
                if (typeof window !== 'undefined' && window.innerWidth > 1024) {
                  clearMenuTimer();
                  setActiveMenu('auth');
                }
              }}
              onMouseLeave={startMenuTimer}
            >
              <button
                className={`relative z-50 flex items-center gap-1 text-[color:var(--color-text-on-image-dark)] transition-colors cursor-pointer ${activeMenu === 'auth' ? 'drop-shadow-[0_0_12px_var(--color-surface)]' : 'hover:drop-shadow-[0_0_12px_var(--color-surface)] drop-shadow-sm/60 md:drop-shadow-md/60'}`}
                onClick={() => {
                  if (activeMenu === 'auth') {
                    setActiveMenu('none');
                  } else {
                    setActiveMenu('auth');
                  }
                }}
                data-testid="profile-menu-trigger"
              >
                <Typography variant="headerLabel" color="inherit" className="hidden md:block">
                  {isAuthenticated && user ? user.firstName : ''}
                </Typography>
                <User className="w-8 h-8 md:w-6 md:h-6 lg:w-8 lg:h-8" />
              </button>
              <HeaderDropdownWindow
                activeMenu={activeMenu === 'auth' ? 'auth' : 'none'}
                onClose={() => setActiveMenu('none')}
                onOverlayEnter={startMenuTimer}
              />
            </div>
          </div>
        </div>
      </motion.header>
    </>
  );
}
