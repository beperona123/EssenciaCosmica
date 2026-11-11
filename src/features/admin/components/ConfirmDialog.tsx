'use client';

import React from 'react';
import { FeedbackModal } from '@/reusable/ui/FeedbackModal';

interface ConfirmDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<unknown>;
  title: string;
  description?: string;
  confirmText?: string;
  cancelText?: string;
}

/**
 * Thin wrapper around FeedbackModal for destructive / sensitive confirmation flows.
 * Confirmation modals do not close on backdrop click or Escape (FeedbackModal behaviour
 * when onCancel is provided).
 */
export function ConfirmDialog({
  isOpen,
  onClose,
  onConfirm,
  title,
  description = 'Esta ação não poderá ser desfeita.',
  confirmText = 'Confirmar',
  cancelText = 'Cancelar',
}: ConfirmDialogProps) {
  return (
    <FeedbackModal
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      message={description}
      onConfirm={onConfirm}
      onCancel={onClose}
      confirmText={confirmText}
      cancelText={cancelText}
    />
  );
}
