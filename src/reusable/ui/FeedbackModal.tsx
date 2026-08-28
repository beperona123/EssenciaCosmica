"use client";

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Check } from 'lucide-react';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { cn } from '@/lib/utils';
import { RoughCard } from '@/reusable/ui/RoughCard';

interface FeedbackModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  message?: string | React.ReactNode;
  children?: React.ReactNode;
  onConfirm?: () => void;
  onCancel?: () => void;
  confirmText?: string;
  cancelText?: string;
  className?: string;
  hideCloseButton?: boolean;
  type?: 'success' | 'error' | 'info' | 'custom';
}

export function FeedbackModal({
  isOpen,
  onClose,
  title,
  message,
  children,
  onConfirm,
  onCancel,
  confirmText = 'OK',
  cancelText = 'Cancelar',
  className,
  hideCloseButton = false,
  type = 'info',
}: FeedbackModalProps) {

  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const hasCancel = !!onCancel;
  const effectiveHideCloseButton = hideCloseButton || hasCancel;

  const handleCloseAction = () => {
    if (hasCancel) {
      // Modais de confirmação (com onCancel) não fecham no Esc ou clicando fora.
      return;
    } else if (onConfirm) {
      onConfirm();
    } else {
      onClose();
    }
  };

  // Fechamento por ESC
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        handleCloseAction();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onConfirm, onClose]);

  // Prevenir scroll do body quando aberto
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = 'unset';
    }
    return () => { document.body.style.overflow = 'unset'; };
  }, [isOpen]);

  if (!mounted) return null;

  const modalContent = (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center">
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="absolute inset-0 bg-black/40 backdrop-blur-sm overflow-y-auto"
            onClick={handleCloseAction}
          />

          {/* Modal Card */}
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 10 }}
            transition={{ duration: 0.2, type: 'spring', bounce: 0.2 }}
            className={cn(
              "relative z-10 w-full max-w-[80%] lg:max-w-3xl",
              className
            )}
            role="dialog"
            aria-modal="true"
            data-testid="feedback-modal"
            data-type={type}
          >
            <RoughCard
              className="flex flex-col items-center justify-center px-6 py-12 text-center text-on-surface lg:px-8 lg:py-18"
              noiseScale={10}
              noiseFrequency={0.1}
              backgroundContent={
                <>
                  <div
                    className="absolute inset-0 z-0 pointer-events-none"
                    style={{
                      backgroundImage: "url('/images/Cloth_Tile_Texture.png')",
                      backgroundRepeat: "repeat",
                      backgroundSize: "600px",
                      opacity: 0.5
                    }}
                  />
                </>
              }
            >
              {!effectiveHideCloseButton && (
                <button
                  onClick={handleCloseAction}
                  className="absolute right-4 top-4 p-1 rounded-full transition-colors cursor-pointer"
                  aria-label="Fechar"
                >
                  <X className="w-5 h-5 text-black/80 hover:text-black" />
                </button>
              )}

              {type === 'success' && (
                <div className="mx-auto mb-6 flex items-center justify-center">
                  <Check className="h-20 w-20 lg:h-30 lg:w-30 text-success" />
                </div>
              )}

              {type === 'error' && (
                <div className="mx-auto mb-6 flex items-center justify-center">
                  <X className="h-20 w-20 lg:h-40 lg:w-40  text-error" />
                </div>
              )}

              <Typography variant="h2" as="h2" className="font-body mb-3">
                {title}
              </Typography>

              <div className="text-on-surface opacity-80 mb-4 w-full">
                {message && (
                  typeof message === 'string' ? (
                    <Typography variant="body">{message}</Typography>
                  ) : (
                    message
                  )
                )}
                {children}
              </div>
              {
                type != "custom" && (
                  <div className="flex gap-4 items-center justify-center w-full lg:max-w-[70%] mt-6">
                    {onCancel && (
                      <Button onClick={onCancel} variant="modal" size="modal" className="flex-1">
                        {cancelText}
                      </Button>
                    )}
                    {onConfirm && (
                      <Button onClick={onConfirm} variant={onCancel ? "destructive" : "modal"} size="modal" className="flex-2">
                        {confirmText}
                      </Button>
                    )}
                  </div>

                )
              }

            </RoughCard>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );

  return createPortal(modalContent, document.body);
}
