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
  destructive?: boolean;
}

// Modais de confirmação não fecham por clique no backdrop ou Escape quando onCancel é fornecido ao FeedbackModal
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
