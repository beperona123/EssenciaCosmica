"use client";

import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import Link from 'next/link';
import { useAuth } from '@/features/auth/providers/AuthProvider';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';

export type MenuType = 'none' | 'auth' | 'cart';

interface HeaderDropdownWindowProps {
  activeMenu: MenuType;
  onClose: () => void;
}

export function HeaderDropdownWindow({ activeMenu, onClose }: HeaderDropdownWindowProps) {
  const { isAuthenticated, logout } = useAuth();
  const isOpen = activeMenu !== 'none';

  return (
    <AnimatePresence>
      {isOpen && (
        <>

          {/* Floating Menu */}
          <motion.div
            className="fixed top-[96px] left-0 w-full md:absolute md:top-[-17px] md:left-1/2 md:-translate-x-1/2 z-30 md:z-[12] md:w-[350px] bg-gradient-to-b md:rounded-2xl from-transparent via-surface-container/60 to-surface-container overflow-hidden cursor-default origin-top"
            initial={{ opacity: 0, scale: 0.95, y: -10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: -10 }}
            transition={{ duration: 0.2 }}
          >
            <div className="p-4 flex flex-col gap-3 pt-6 md:pt-20">
              {activeMenu === 'auth' && (
                <>
                  {!isAuthenticated ? (
                    <>
                      <Link href="/entrar" onClick={onClose} className="w-full">
                        <Button variant="header" size="header">
                          Entrar
                        </Button>
                      </Link>
                      <Link href="/cadastro" onClick={onClose} className="w-full">
                        <Button variant="header" size="header" className="border-none bg-gray-300 text-black hover:bg-white">
                          Criar uma conta
                        </Button>
                      </Link>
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
                <div className="flex flex-col items-center justify-center py-6">
                  <Typography variant="body" color="dark-bg" className="text-center opacity-80 mb-4">
                    Seu carrinho está vazio.
                  </Typography>
                  <Button variant="header" size="header" className="border-none bg-white text-black hover:bg-gray-200" onClick={onClose}>
                    Continuar comprando
                  </Button>
                </div>
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
