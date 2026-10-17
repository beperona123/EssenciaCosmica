"use client";

import React from 'react';
import Image from 'next/image';
import { motion, AnimatePresence } from 'framer-motion';
import { TransitionLink as Link } from '@/reusable/ui/TransitionLink';
import { useAuth } from '@/features/auth/providers/AuthProvider';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { RoughCard } from '@/reusable/ui/RoughCard';
import { FeedbackModal } from '@/reusable/ui/FeedbackModal';

import { useCartStore, CartItem } from '@/store/useCartStore';
import { useCartReservations } from '@/features/checkout/hooks/useCartReservations';
import { ReservationCountdown } from '@/reusable/ui/ReservationCountdown';

export type MenuType = 'none' | 'auth' | 'cart';

function CartDropdownItem({ item, isUnreserved }: { item: CartItem; isUnreserved: boolean }) {
  const { updateQuantity, removeItem } = useCartStore();
  const [localQuantity, setLocalQuantity] = React.useState(item.quantity);
  // Reserving again may lower the line in the store; follow it, or the
  // debounced write below would put the old quantity back.
  const [storedQuantity, setStoredQuantity] = React.useState(item.quantity);
  if (item.quantity !== storedQuantity) {
    setStoredQuantity(item.quantity);
    setLocalQuantity(item.quantity);
  }
  const debounceRef = React.useRef<NodeJS.Timeout | null>(null);

  const formatPrice = (price: number) =>
    new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(price);

  React.useEffect(() => {
    if (localQuantity !== item.quantity) {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => {
        updateQuantity(item.productId, localQuantity);
      }, 300);
    }
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [localQuantity, item.quantity, item.productId, updateQuantity]);

  const handleDecrease = () => {
    if (localQuantity === 1) {
      removeItem(item.productId);
    } else {
      setLocalQuantity(prev => prev - 1);
    }
  };

  const handleIncrease = () => {
    setLocalQuantity(prev => prev + 1);
  };

  return (
    <div className={`flex justify-between items-end py-2 w-full rounded-sm px-2 ${isUnreserved ? 'bg-white/5 border border-outline/40 last:border-outline/40' : 'bg-white/10 border-b border-surface last:border-0'}`}>
      <div className="flex flex-row items-end gap-3 w-full">
        {/* Product media is served straight from the CDN (`/media/<hash>.<ext>`, immutable cache) or a pasted
            URL from any host: `unoptimized` skips `/_next/image`, so no host ever needs `remotePatterns`. */}
        <Image src={item.image} alt={item.name} width={96} height={96} unoptimized className="md:w-24 w-12 h-12 md:h-24 object-cover rounded-sm shrink-0" />
        <div className="w-full flex flex-col">
          <div className="flex items-center gap-2">
            <Typography variant="label" color="dark-bg" className="text-[0.5rem] md:!text-xs whitespace-nowrap opacity-70" >{item.category}</Typography>
            {isUnreserved && (
              <span className="text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-white/10 text-on-surface/80 border border-outline/30">
                Prioridade liberada
              </span>
            )}
          </div>
          <Typography variant="h3" color="dark-bg" className="whitespace-nowrap">{item.name}</Typography>
        </div>
      </div>

      <div className="w-full flex flex-col items-end gap-2">
        <div className="flex justify-stretch items-center border border-white rounded-md transition-opacity duration-300 opacity-70 hover:opacity-100">
          <button aria-label="-" onClick={handleDecrease} className="px-2 md:px-3 py-0.5 md:py-1 text-white cursor-pointer transition-opacity">-</button>
          <span className="w-6 text-center text-white font-body text-xs md:text-sm">{localQuantity}</span>
          <button aria-label="+" onClick={handleIncrease} className="px-2 md:px-3 py-0.5 md:py-1 text-white cursor-pointer transition-opacity">+</button>
        </div>
        <Typography variant="body" color="dark-bg" className="!text-base">{formatPrice(item.price * localQuantity)}</Typography>
      </div>
    </div>
  );
}

function CartDropdown({ onClose }: { onClose: () => void }) {
  const { items } = useCartStore();
  const { secondsLeft, status, lastOutcome, reserveAgain } = useCartReservations();
  const isReserved = status === 'reserved' || status === 'ending';
  const isUnreserved = status === 'unreserved';
  const [isReserving, setIsReserving] = React.useState(false);

  const formatPrice = (price: number) =>
    new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(price);

  const subtotal = items.reduce((acc, item) => acc + item.price * item.quantity, 0);

  const handleReserveAgain = async () => {
    setIsReserving(true);
    try {
      await reserveAgain();
    } finally {
      setIsReserving(false);
    }
  };

  if (items.length === 0) {
    if (lastOutcome?.kind === 'soldOut') {
      return (
        <div className="w-full flex flex-col justify-center items-center gap-4 px-8 pt-10 pb-12 lg:min-w-[600px]">
          <Typography variant="h3" color="dark-bg">Meu Carrinho</Typography>
          <Typography variant="body" color="dark-bg" className="text-center opacity-80">
            Que pena, os produtos do seu carrinho esgotaram no estoque
          </Typography>
          <Link href="/produtos" onClick={onClose} className="flex flex-col justify-center items-center w-full">
            <Button variant="main" size="lg">
              Confira nossos Produtos
            </Button>
          </Link>
        </div>
      );
    }
    return (
      <div className="w-full flex flex-col justify-center items-center gap-4 px-8 pt-10 pb-12 lg:min-w-[600px]">
        <Typography variant="h3" color="dark-bg">Meu Carrinho</Typography>
        <Typography variant="body" color="dark-bg" className="text-center opacity-80">
          Seu carrinho está vazio
        </Typography>
        <Link href="/produtos" onClick={onClose} className="flex flex-col justify-center items-center w-full">
          <Button variant="main" size="lg">
            Confira nossos Produtos
          </Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="w-full flex flex-col justify-center items-center gap-4">
      <Typography variant="h3" color="dark-bg">Meu Carrinho</Typography>
      {isReserved && (
        <div className="flex flex-col items-center gap-1.5 text-center px-4">
          <ReservationCountdown secondsLeft={secondsLeft} />
          <Typography variant="body" color="dark-bg" className="!text-xs opacity-75 max-w-md">
            Se o tempo terminar, você não perde o carrinho: basta clicar em reservar novamente para checar a disponibilidade no estoque.
          </Typography>
        </div>
      )}
      {status === 'unreserved' && (
        <div className="flex flex-col items-center gap-2 text-center px-4 py-3 bg-white/5 border border-outline/30 rounded-md w-full">
          <Typography variant="body" color="dark-bg" className="!text-sm text-center">
            A reserva temporária dos seus itens expirou. Se os produtos ainda estiverem disponíveis no estoque, reservamos novamente para você sem problema.
          </Typography>
          <Button
            variant="main"
            size="sm"
            onClick={handleReserveAgain}
            disabled={isReserving}
            className="w-full sm:w-auto mt-1"
          >
            {isReserving ? 'Reservando...' : 'Reservar novamente'}
          </Button>
        </div>
      )}
      {lastOutcome?.kind === 'partial' && (
        <div className="flex flex-col items-center gap-1 text-center px-4 py-2 bg-white/5 border border-outline/30 rounded-md w-full">
          <Typography variant="body" color="dark-bg" className="!text-sm font-medium">
            Alguns itens foram ajustados de acordo com o estoque disponível:
          </Typography>
          <div className="flex flex-col gap-0.5 text-xs opacity-85">
            {lastOutcome.changes.map((c) => (
              <div key={c.productId}>
                {c.granted === 0
                  ? `${c.name}: esgotado`
                  : `${c.name}: você queria ${c.wanted}, restam ${c.granted}`}
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="flex flex-col gap-2 justify-center items-center lg:min-w-[600px] w-full">
        {items.map(item => (
          <CartDropdownItem key={item.productId} item={item} isUnreserved={isUnreserved} />
        ))}
      </div>

      <div className="flex justify-between items-center border-t border-surface pt-4 mt-2 w-full">
        <Typography variant="body" color="dark-bg">Subtotal</Typography>
        <Typography variant="body" color="dark-bg" className="font-bold">{formatPrice(subtotal)}</Typography>
      </div>

      <div className="flex flex-col justify-center items-stretch lg:flex-row gap-2 mt-1 w-full">
        <Link href="/produtos" onClick={onClose} className="w-full flex lg:flex-[2]">
          <Button variant="outline" size="lg" className="!text-white">
            Continuar Comprando
          </Button>
        </Link>
        <Link href="/carrinho" onClick={onClose} className="w-full flex lg:flex-[3]">
          <Button variant="main" size="lg">
            Finalizar Compra
          </Button>
        </Link>
      </div>
    </div>
  );
}

interface HeaderDropdownWindowProps {
  activeMenu: MenuType;
  onClose: () => void;
  onOverlayEnter?: () => void;
}

export function HeaderDropdownWindow({ activeMenu, onClose, onOverlayEnter }: HeaderDropdownWindowProps) {
  const { isAuthenticated, logout } = useAuth();
  const isOpen = activeMenu !== 'none';
  const [modalState, setModalState] = React.useState<{
    isOpen: boolean;
    title: string;
    message: string;
    type: 'success' | 'error' | 'info';
    onConfirm?: () => void;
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
    <AnimatePresence>
      {isOpen && (
        <>
          {/* Click Outside Overlay — pointer-only; Escape is its keyboard counterpart (effect above). */}
          <div
            aria-hidden="true"
            className="fixed inset-0 z-20 cursor-default"
            onClick={onClose}
            onMouseEnter={onOverlayEnter}
          />

          {/* Floating Menu */}
          <motion.div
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
                      backgroundImage: "url('/images/cloth_tile_texture.png')",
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

                {activeMenu === 'cart' && (
                  <CartDropdown onClose={onClose} />
                )}
              </div>
            </RoughCard>
          </motion.div>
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
