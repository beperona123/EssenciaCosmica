"use client";

import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { TransitionLink as Link } from '@/reusable/ui/TransitionLink';
import { useAuth } from '@/features/auth/providers/AuthProvider';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { RoughCard } from '@/reusable/ui/RoughCard';

export type MenuType = 'none' | 'auth' | 'cart';

interface HeaderDropdownWindowProps {
  activeMenu: MenuType;
  onClose: () => void;
  onOverlayEnter?: () => void;
}

export function HeaderDropdownWindow({ activeMenu, onClose, onOverlayEnter }: HeaderDropdownWindowProps) {
  const { isAuthenticated, logout } = useAuth();
  const isOpen = activeMenu !== 'none';

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          {/* Click Outside Overlay */}
          <div
            className="fixed inset-0 z-20 cursor-default"
            onClick={onClose}
            onMouseEnter={onOverlayEnter}
          />

          {/* Floating Menu */}
          <motion.div
            className="fixed left-1/2 -translate-x-1/2 top-[15vh] lg:absolute mx-0 flex flex-col w-[90%] lg:min-w-[500px] min-h-[400px] lg:top-[60px] lg:h-full lg:right-0 lg:left-auto lg:translate-x-0 z-30 cursor-default"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
          >
            <RoughCard showShadow={true} containerClassName="flex flex-col justify-center items-center w-full h-full"
              noiseScale={10}
              noiseFrequency={0.1}
              backgroundContent={
                <>
                  {/* Texture Background */}
                  <div
                    className="absolute inset-0 z-0 pointer-events-none"
                    style={{
                      backgroundImage: "url('/images/Cloth_Tile_Texture.png')",
                      backgroundRepeat: "repeat",
                      backgroundSize: "600px"
                    }}
                  />
                  {/* Color Overlay with Mix Blend */}
                  <div className="absolute inset-0 z-0 pointer-events-none bg-surface-container/80 mix-blend-multiply" />
                </>
              }>
              <div className="w-full flex flex-col justify-center items-center gap-2 px-8 pt-10 pb-12">
                {activeMenu === 'auth' && (
                  <>
                    {!isAuthenticated ? (
                      <>
                        <div className='flex flex-col justify-center items-center w-full gap-4'>
                          <Typography variant='body' color="dark-bg">
                            Já possúi uma conta?
                          </Typography>
                          <Link href="/login" onClick={onClose} className="flex flex-col justify-center items-center w-full">
                            <Button variant="headerDropdown" size="header">
                              Login
                            </Button>
                          </Link>
                        </div>
                        <div className="flex items-center w-full gap-4 py-2">
                          <div className="flex-1 h-px bg-white" />
                          <Typography variant="body" color="dark-bg" className="text-xs uppercase tracking-widest">ou</Typography>
                          <div className="flex-1 h-px bg-white" />
                        </div>
                        <div className='flex flex-col justify-center items-center w-full gap-4'>
                          <Typography variant='body' color="dark-bg">
                            Primeira compra?
                          </Typography>
                          <Link href="/cadastro" onClick={onClose} className="flex flex-col justify-center items-center w-full">
                            <Button variant="headerDropdown" size="header">
                              Criar uma conta
                            </Button>
                          </Link>

                        </div>
                      </>
                    ) : (
                      <>
                        <Link href="/perfil" onClick={onClose} className="w-full text-left py-2 hover:bg-primary/10 rounded px-2 transition-colors">
                          <Typography variant="body" color="dark-bg">Acesso à conta</Typography>
                        </Link>
                        <button
                          onClick={() => {
                            logout();
                            onClose();
                          }}
                          className="w-full text-left py-2 text-red-400 hover:bg-red-900/30 rounded px-2 transition-colors mt-2"
                        >
                          <Typography variant="body" color="dark-bg" className="text-red-400">Sair</Typography>
                        </button>
                      </>
                    )}
                  </>
                )}

                {activeMenu === 'cart' && (
                  <div className="w-full flex flex-col items-center justify-center gap-3">
                    <Typography variant="body" color="dark-bg" className="text-center opacity-80">
                      Seu carrinho está vazio
                    </Typography>
                    <Link href="/produtos" className="flex flex-col justify-center items-center w-full">
                      <Button variant="headerDropdown" size="header">
                        Confira nossos Produtos
                      </Button>
                    </Link>
                  </div>
                )}
              </div>
            </RoughCard>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
