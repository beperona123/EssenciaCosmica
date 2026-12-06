"use client";

import React, { useState, useEffect, useRef } from 'react';
import { TransitionLink as Link } from '@/reusable/ui/TransitionLink';
import { ShoppingCart, User } from 'lucide-react';
import { LogoHorizontal } from '@/reusable/brand/LogoHorizontal';
import { LogoIcon } from '@/reusable/brand/LogoIcon';
import { useAuth } from '@/features/auth/providers/AuthProvider';
import { HeaderDropdownWindow, MenuType } from '@/reusable/layout/HeaderDropdownWindow';
import { Typography } from '@/reusable/ui/typography';
import { m, AnimatePresence } from "framer-motion";
import { useCartStore } from '@/store/useCartStore';
import { onAfterLoad } from '@/hooks/useAfterLoad';
import { DeferredCartDrawer } from '@/features/checkout/components/DeferredCartDrawer';

/** perf-home-startup-js: the cart drawer's code is fetched after the page load; a touch on the icon starts it now. */
const warmCart = () => {
  void DeferredCartDrawer.preload();
};

// M-05: the cart drawer's paper; fetched right after the page loads (not competing with the
// first screen), so its first open is still never black.
const DRAWER_TEXTURE_SRC = '/images/cloth_tile_texture.webp';

function HeaderBackground() {
  return (
    // The torn edge of tile_top.webp sits at 11-14% of the image height. Drawn at the window height it
    // sank lower on tall screens; `--header-paper-h` (globals.css) fixes it per device, and the cart
    // panel starts below the matching `--header-edge-bottom`.
    <div
      data-testid="header-paper"
      className="fixed top-0 left-0 w-full h-[var(--header-paper-h)] z-20 pointer-events-none overflow-hidden lg:translate-x-[0px]"
    >
      <div className="w-full h-full paper-top" />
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

export function PublicHeader({ navItems = [], centerContent, animateIntro = false }: PublicHeaderProps & { animateIntro?: boolean }) {
  useEffect(
    () =>
      onAfterLoad(() => {
        new window.Image().src = DRAWER_TEXTURE_SRC;
      }),
    [],
  );
  const { isAuthenticated, user } = useAuth();
  const { items, isCartDrawerOpen, openCartDrawer, closeCartDrawer } = useCartStore();
  const totalQuantity = items.reduce((acc, item) => acc + item.quantity, 0);
  const [activeMenu, setActiveMenu] = useState<MenuType>('none');

  const timerRef = useRef<NodeJS.Timeout | null>(null);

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

      {/* storefront-home-css-intro: the home's intro fades the bar in with CSS (globals.css), timed
          to the paper tear, so it never waits for hydration. */}
      <header
        className={`fixed top-0 left-0 w-full flex justify-between items-center px-page-margin py-4 md:py-3 z-[60] ${animateIntro ? 'header-intro' : ''}`}
      >
        {/* Left: Logo */}
        <div className="flex justify-start items-center relative z-50">
          <Link href="/" aria-label="Essência Cósmica - Página inicial">
            {/* Mobile Logo Icon */}
            <LogoIcon className="block md:hidden w-16 h-16 text-[color:var(--color-logo-color)] hover:drop-shadow-[0_0_12px_var(--color-surface)] transition-colors duration-300 drop-shadow-sm/60" />
            {/* Desktop Vertical Logo */}
            <LogoHorizontal className="hidden md:block w-32 h-auto lg:w-48 text-[color:var(--color-logo-color)] hover:drop-shadow-[0_0_12px_var(--color-surface)] transition-colors duration-300 cursor-pointer drop-shadow-md/60" />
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
              // Click-only menus (fix-e2e-desktop-cart-drawer-flake): hovering
              // only keeps an open menu from closing on its leave timer.
              onMouseEnter={clearMenuTimer}
              onMouseLeave={startMenuTimer}
            >
              <button
                data-testid="header-cart-trigger"
                aria-label="Abrir carrinho"
                aria-expanded={activeMenu === 'cart'}
                onPointerEnter={warmCart}
                onPointerDown={warmCart}
                onFocus={warmCart}
                className={`relative z-50 text-[color:var(--color-text-on-image-dark)] transition-colors cursor-pointer ${activeMenu === 'cart' ? 'drop-shadow-[0_0_12px_var(--color-surface)]' : 'hover:drop-shadow-[0_0_12px_var(--color-surface)] drop-shadow-sm/60 md:drop-shadow-md/60'}`}
                onClick={() => {
                  if (activeMenu === 'cart') {
                    handleSetActiveMenu('none');
                  } else {
                    handleSetActiveMenu('cart');
                  }
                }}
              >
                <m.div
                  key={totalQuantity}
                  initial={totalQuantity > 0 ? { scale: 1.2 } : { scale: 1 }}
                  animate={{ scale: 1 }}
                  transition={{ type: "spring", stiffness: 300, damping: 15 }}
                  className="relative flex items-center justify-center"
                >
                  <ShoppingCart className="w-8 h-8 md:w-6 md:h-6 lg:w-7 lg:h-7" />
                  
                  <AnimatePresence>
                    {totalQuantity > 0 && (
                      <m.div
                        initial={{ opacity: 0, scale: 0 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0 }}
                        className="absolute -top-2 -right-2 bg-primary text-white text-[10px] md:text-xs font-bold w-5 h-5 md:w-6 md:h-6 flex items-center justify-center rounded-full shadow-md"
                      >
                        {totalQuantity}
                      </m.div>
                    )}
                  </AnimatePresence>
                </m.div>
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
              onMouseEnter={clearMenuTimer}
              onMouseLeave={startMenuTimer}
            >
              <button
                className={`relative z-50 flex items-end justify-center gap-1 text-[color:var(--color-text-on-image-dark)] transition-colors cursor-pointer ${activeMenu === 'auth' ? 'drop-shadow-[0_0_12px_var(--color-surface)]' : 'hover:drop-shadow-[0_0_12px_var(--color-surface)] drop-shadow-sm/60 md:drop-shadow-md/60'}`}
                onClick={() => {
                  if (activeMenu === 'auth') {
                    handleSetActiveMenu('none');
                  } else {
                    handleSetActiveMenu('auth');
                  }
                }}
                data-testid="profile-menu-trigger"
                aria-expanded={activeMenu === 'auth'}
                aria-label={isAuthenticated && user ? user.firstName : 'Minha conta'}
              >
                <User className="w-8 h-8 md:w-6 md:h-6 lg:w-7 lg:h-7" />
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
      </header>
    </>
  );
}
