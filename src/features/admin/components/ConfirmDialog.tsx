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
  /** Irreversible action (delete, cancel a NF-e): the confirm button takes the destructive colour. */
  destructive?: boolean;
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
  description,
  confirmText = 'Confirmar',
  cancelText = 'Cancelar',
  destructive = false,
}: ConfirmDialogProps) {
  const resolvedDescription =
    description ?? (destructive ? undefined : 'Esta ação não poderá ser desfeita.');

  return (
    <FeedbackModal
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      message={resolvedDescription}
      onConfirm={onConfirm}
      onCancel={onClose}
      confirmText={confirmText}
      cancelText={cancelText}
      destructive={destructive}
    />
  );
}
