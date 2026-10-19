"use client";

import React, { useState, useEffect, useRef } from 'react';
import { TransitionLink as Link } from '@/reusable/ui/TransitionLink';
import { ShoppingCart, User } from 'lucide-react';
import { LogoHorizontal } from '@/reusable/brand/LogoHorizontal';
import { LogoIcon } from '@/reusable/brand/LogoIcon';
import { useAuth } from '@/features/auth/providers/AuthProvider';
import { HeaderDropdownWindow, MenuType } from '@/reusable/layout/HeaderDropdownWindow';
import { Typography } from '@/reusable/ui/typography';
import { motion, AnimatePresence } from "framer-motion";
import { useCartStore } from '@/store/useCartStore';
import { useTransition } from '@/reusable/providers/TransitionProvider';

function HeaderBackground() {
  return (
    <div className="fixed top-0 left-0 w-full h-[100vh] z-20 pointer-events-none overflow-hidden lg:translate-x-[0px]">
      <div
        className="w-full h-full"
        style={{
          backgroundImage: "url('/images/tile_top.png')",
          backgroundRepeat: "repeat-x",
          backgroundPosition: "top center",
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
  const { items, isCartDrawerOpen, openCartDrawer, closeCartDrawer } = useCartStore();
  const totalQuantity = items.reduce((acc, item) => acc + item.quantity, 0);
  const [activeMenu, setActiveMenu] = useState<MenuType>('none');
  const { showOverlay } = useTransition();
  const isHidden = showOverlay || (animateIntro && !isRevealed);

  const headerRef = useRef<HTMLElement | null>(null);
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const lastCartHoverRef = useRef<number>(0);
  const lastAuthHoverRef = useRef<number>(0);

  const clearMenuTimer = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
  };

  const handleSetActiveMenu = (menu: MenuType) => {
    setActiveMenu(menu);
    if (menu === 'cart') {
      openCartDrawer();
    } else if (activeMenu === 'cart' || isCartDrawerOpen) {
      closeCartDrawer();
    }
  };

  const startMenuTimer = () => {
    if (typeof window !== 'undefined' && window.innerWidth > 1024) {
      clearMenuTimer();
      timerRef.current = setTimeout(() => {
        handleSetActiveMenu('none');
      }, 20000);
    }
  };

  // The cart panel sits below the header (never over it), so it needs the header's real height.
  useEffect(() => {
    const header = headerRef.current;
    if (!header) return;
    const root = document.documentElement;
    const publishHeight = () => {
      root.style.setProperty('--header-h', `${Math.round(header.getBoundingClientRect().height)}px`);
    };
    publishHeight();
    window.addEventListener('resize', publishHeight);
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(publishHeight) : null;
    observer?.observe(header);
    return () => {
      window.removeEventListener('resize', publishHeight);
      observer?.disconnect();
      root.style.removeProperty('--header-h');
    };
  }, []);

  useEffect(() => {
    const unsub = useCartStore.subscribe((state, prevState) => {
      if (state.isCartDrawerOpen !== prevState.isCartDrawerOpen) {
        if (state.isCartDrawerOpen) {
          setActiveMenu('cart');
        } else {
          setActiveMenu((prev) => (prev === 'cart' ? 'none' : prev));
        }
      }
    });
    return () => {
      unsub();
      clearMenuTimer();
    };
  }, []);



  return (
    <>
      <HeaderBackground />

      <motion.header
        ref={headerRef}
        initial={{ opacity: 0, y: -20 }}
        animate={isHidden ? { opacity: 0, y: -20 } : { opacity: 1, y: 0 }}
        transition={{ duration: 0.8, delay: isHidden ? 0 : (animateIntro ? 0.6 : 0.2), ease: "easeOut" }}
        className="fixed top-0 left-0 w-full flex justify-between items-center px-page-margin py-4 z-[60]"
      >
        {/* Left: Logo */}
        <div className="flex justify-start items-center relative z-50">
          <Link href="/" aria-label="Essência Cósmica - Página inicial">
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
                if (typeof window !== 'undefined' && window.innerWidth > 1024 && activeMenu !== 'auth') {
                  lastCartHoverRef.current = Date.now();
                  clearMenuTimer();
                  handleSetActiveMenu('cart');
                }
              }}
              onMouseLeave={startMenuTimer}
            >
              <button
                data-testid="header-cart-trigger"
                aria-label="Abrir carrinho"
                className={`relative z-50 text-[color:var(--color-text-on-image-dark)] transition-colors cursor-pointer ${activeMenu === 'cart' ? 'drop-shadow-[0_0_12px_var(--color-surface)]' : 'hover:drop-shadow-[0_0_12px_var(--color-surface)] drop-shadow-sm/60 md:drop-shadow-md/60'}`}
                onClick={() => {
                  if (Date.now() - lastCartHoverRef.current < 500) {
                    handleSetActiveMenu('cart');
                    return;
                  }
                  if (activeMenu === 'cart') {
                    handleSetActiveMenu('none');
                  } else {
                    handleSetActiveMenu('cart');
                  }
                }}
              >
                <motion.div
                  key={totalQuantity}
                  initial={totalQuantity > 0 ? { scale: 1.2 } : { scale: 1 }}
                  animate={{ scale: 1 }}
                  transition={{ type: "spring", stiffness: 300, damping: 15 }}
                  className="relative flex items-center justify-center"
                >
                  <ShoppingCart className="w-8 h-8 md:w-6 md:h-6 lg:w-8 lg:h-8" />
                  
                  <AnimatePresence>
                    {totalQuantity > 0 && (
                      <motion.div
                        initial={{ opacity: 0, scale: 0 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0 }}
                        className="absolute -top-2 -right-2 bg-primary text-white text-[10px] md:text-xs font-bold w-5 h-5 md:w-6 md:h-6 flex items-center justify-center rounded-full shadow-md"
                      >
                        {totalQuantity}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </motion.div>
              </button>
              <HeaderDropdownWindow
                activeMenu={activeMenu === 'cart' ? 'cart' : 'none'}
                onClose={() => handleSetActiveMenu('none')}
                onOverlayEnter={startMenuTimer}
              />
            </div>

            {/* Auth Trigger Group */}
            <div
              className="relative flex items-center justify-center"
              onMouseEnter={() => {
                if (typeof window !== 'undefined' && window.innerWidth > 1024 && !isCartDrawerOpen) {
                  lastAuthHoverRef.current = Date.now();
                  clearMenuTimer();
                  handleSetActiveMenu('auth');
                }
              }}
              onMouseLeave={startMenuTimer}
            >
              <button
                className={`relative z-50 flex items-end justify-center gap-1 text-[color:var(--color-text-on-image-dark)] transition-colors cursor-pointer ${activeMenu === 'auth' ? 'drop-shadow-[0_0_12px_var(--color-surface)]' : 'hover:drop-shadow-[0_0_12px_var(--color-surface)] drop-shadow-sm/60 md:drop-shadow-md/60'}`}
                onClick={() => {
                  if (Date.now() - lastAuthHoverRef.current < 500) {
                    handleSetActiveMenu('auth');
                    return;
                  }
                  if (activeMenu === 'auth') {
                    handleSetActiveMenu('none');
                  } else {
                    handleSetActiveMenu('auth');
                  }
                }}
                data-testid="profile-menu-trigger"
                aria-label={isAuthenticated && user ? user.firstName : 'Minha conta'}
              >
                <User className="w-8 h-8 md:w-6 md:h-6 lg:w-8 lg:h-8" />
                <Typography variant="headerLabel" color="inherit" className="hidden md:block">
                  {isAuthenticated && user ? user.firstName : ''}
                </Typography>
              </button>
              <HeaderDropdownWindow
                activeMenu={activeMenu === 'auth' ? 'auth' : 'none'}
                onClose={() => handleSetActiveMenu('none')}
                onOverlayEnter={startMenuTimer}
                withCart={false}
              />
            </div>
          </div>
        </div>
      </motion.header>
    </>
  );
}
