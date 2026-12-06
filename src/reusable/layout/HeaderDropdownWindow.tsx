"use client";

import React from 'react';
import { m, AnimatePresence } from 'framer-motion';
import { TransitionLink as Link } from '@/reusable/ui/TransitionLink';
import { useAuth } from '@/features/auth/providers/AuthProvider';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { RoughCard } from '@/reusable/ui/RoughCard';
import { FeedbackModal } from '@/reusable/ui/FeedbackModal';
import { DeferredCartDrawer as CartDrawer } from '@/features/checkout/components/DeferredCartDrawer';

export type MenuType = 'none' | 'auth' | 'cart';

interface HeaderDropdownWindowProps {
  activeMenu: MenuType;
  onClose: () => void;
  onOverlayEnter?: () => void;
  /** The header mounts one window per menu; only the cart's needs the cart panel. */
  withCart?: boolean;
}

export function HeaderDropdownWindow({ activeMenu, onClose, onOverlayEnter, withCart = true }: HeaderDropdownWindowProps) {
  const { isAuthenticated, logout } = useAuth();
  const isOpen = activeMenu !== 'none';
  const [modalState, setModalState] = React.useState<{
    isOpen: boolean;
    title: string;
    message: string;
    type: 'success' | 'error' | 'info';
    onConfirm?: () => void | Promise<unknown>;
    onCancel?: () => void;
  }>({ isOpen: false, title: '', message: '', type: 'info' });

  const closeModal = () => setModalState(prev => ({ ...prev, isOpen: false }));

  // Escape closes the open menu — the keyboard counterpart of clicking outside it.
  React.useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  return (
    <>
    {/* The cart is its own panel, below the header; this window only floats the account menu. */}
    {withCart && <CartDrawer isOpen={activeMenu === 'cart'} onClose={onClose} onOverlayEnter={onOverlayEnter} />}

    <AnimatePresence>
      {activeMenu === 'auth' && (
        <>
          {/* Click Outside Overlay — pointer-only; Escape is its keyboard counterpart (effect above). */}
          <div
            aria-hidden="true"
            className="fixed inset-0 z-20 cursor-default"
            onClick={onClose}
            onMouseEnter={onOverlayEnter}
          />

          {/* Floating Menu */}
          <m.div
            className="fixed left-1/2 -translate-x-1/2 top-[15vh] lg:absolute mx-0 flex flex-col w-[90%] lg:w-fit lg:min-w-[300px] min-h-[400px] lg:top-[60px] lg:h-auto lg:right-0 lg:left-auto lg:translate-x-0 z-30 cursor-default"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
          >
            <RoughCard showShadow={true} containerClassName="flex flex-col justify-center items-center w-full h-auto"
              noiseScale={10}
              noiseFrequency={0.1}
              backgroundContent={
                <>
                  {/* Texture Background */}
                  <div
                    className="absolute inset-0 z-0 pointer-events-none"
                    style={{
                      backgroundImage: "url('/images/cloth_tile_texture.webp')",
                      backgroundRepeat: "repeat",
                      backgroundSize: "600px"
                    }}
                  />
                  {/* Color Overlay with Mix Blend */}
                  <div className="absolute inset-0 z-0 pointer-events-none bg-surface-container/80 mix-blend-multiply" />
                </>
              }>
              <div className="w-full flex flex-col justify-center items-center gap-2 px-4 md:px-8 pt-10 pb-12">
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
                      <div className='flex flex-col justify-center items-center w-full'>
                        <Typography variant='h3' color="dark-bg" className="mb-6 ">
                          Bem-vindo(a)!
                        </Typography>
                        <div className="flex flex-col justify-center items-center w-full gap-4">
                          <Link href="/perfil" onClick={onClose} className="text-white cursor-pointer hover:text-shadow-md/60 hover:text-shadow-[0_0_12px_var(--color-surface)] transition-colors duration-300 w-fit flex flex-col justify-center items-end">
                            <Typography variant="body" color="inherit" className="tracking-widest">
                              Perfil
                            </Typography>
                          </Link>
                          <Link href="/perfil/pedidos" onClick={onClose} className="hover:text-shadow-md/60 hover:text-shadow-[0_0_12px_var(--color-surface)] text-white cursor-pointer transition-colors duration-300 w-fit flex flex-col justify-center items-end">
                            <Typography variant="body" color="inherit" className="tracking-widest">
                              Pedidos
                            </Typography>
                          </Link>
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              setModalState({
                                isOpen: true,
                                title: 'Sair da conta',
                                message: 'Você realmente deseja sair da sua conta?',
                                type: 'info',
                                onConfirm: async () => {
                                  await logout();
                                  // Full reload on purpose: the server-rendered header and cached pages must drop the signed-in session.
                                  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
                                  window.location.href = '/';
                                },
                                onCancel: closeModal
                              });
                            }}
                            className="hover:text-shadow-md/60 hover:text-shadow-[0_0_12px_var(--color-surface)] text-red-400 cursor-pointer transition-colors duration-300 w-fit flex flex-col justify-center items-end"
                          >
                            <Typography variant="body" as="span" color="inherit" className="tracking-widest">
                              Sair
                            </Typography>
                          </button>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            </RoughCard>
          </m.div>
        </>
      )}
    </AnimatePresence>

    <FeedbackModal
      isOpen={modalState.isOpen}
      onClose={closeModal}
      title={modalState.title}
      message={modalState.message}
      onConfirm={modalState.onConfirm}
      onCancel={modalState.onCancel}
      type={modalState.type}
    />
    </>
  );
}
