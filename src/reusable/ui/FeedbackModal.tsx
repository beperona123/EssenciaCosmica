import React, { useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Check } from 'lucide-react';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { cn } from '@/lib/utils';

interface FeedbackModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  message: string | React.ReactNode;
  onConfirm?: () => void;
  confirmText?: string;
  className?: string;
  hideCloseButton?: boolean;
  type?: 'success' | 'error' | 'info';
}

export function FeedbackModal({
  isOpen,
  onClose,
  title,
  message,
  onConfirm,
  confirmText = 'OK',
  className,
  hideCloseButton = false,
  type = 'info',
}: FeedbackModalProps) {

  // Fechamento por ESC
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // Prevenir scroll do body quando aberto
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = 'unset';
    }
    return () => { document.body.style.overflow = 'unset'; };
  }, [isOpen]);

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-100 flex items-center justify-center">
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="absolute inset-0 bg-black/40 backdrop-blur-sm"
            onClick={onClose}
          />

          {/* Modal Card */}
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 10 }}
            transition={{ duration: 0.2, type: 'spring', bounce: 0.2 }}
            className={cn(
              "relative flex justify-center items-center bg-surfaceContainer text-on-surface p-8 max-w-3xl w-full z-10 flex-col text-center",
              className
            )}
            style={{ borderRadius: "var(--radius)" }}
            role="dialog"
            aria-modal="true"
          >
            {!hideCloseButton && (
              <button
                onClick={onClose}
                className="absolute right-4 top-4 p-1 rounded-full transition-colors cursor-pointer"
                aria-label="Fechar"
              >
                <X className="w-5 h-5 text-outline hover:text-on-surface" />
              </button>
            )}

            {type === 'success' && (
              <div className="mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-full bg-successContainer">
                <Check className="h-10 w-10 text-success" />
              </div>
            )}
            
            {type === 'error' && (
              <div className="mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-full bg-errorContainer">
                <X className="h-10 w-10 text-error" />
              </div>
            )}

            <Typography variant="h4" as="h2" className="mb-3">
              {title}
            </Typography>

            <div className="text-on-surface opacity-80 mb-6">
              {typeof message === 'string' ? (
                <Typography variant="body">{message}</Typography>
              ) : (
                message
              )}
            </div>

            {onConfirm && (
              <Button onClick={onConfirm} variant="modal" size="modal">
                {confirmText}
              </Button>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
