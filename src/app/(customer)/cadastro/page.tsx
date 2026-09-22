"use client";

import React from 'react';
import { AuthLayout } from '@/features/auth/components/AuthLayout';
import { RegisterFlow } from '@/features/auth/components/RegisterFlow';
import { PublicHeader } from '@/reusable/layout/PublicHeader';
import { useAuth } from '@/features/auth/providers/AuthProvider';
import { FeedbackModal } from '@/reusable/ui/FeedbackModal';

export default function RegisterPage() {
  const { isAuthenticated, logout } = useAuth();
  const [modalOpen, setModalOpen] = React.useState(false);

  // Adjusted during render (React's documented pattern for syncing state off a
  // changing value — https://react.dev/learn/you-might-not-need-an-effect),
  // not in an effect: opens the logout-confirm modal the moment `isAuthenticated`
  // turns true, without an extra post-render pass.
  const [prevIsAuthenticated, setPrevIsAuthenticated] = React.useState(isAuthenticated);
  if (isAuthenticated !== prevIsAuthenticated) {
    setPrevIsAuthenticated(isAuthenticated);
    if (isAuthenticated) setModalOpen(true);
  }

  const handleConfirmLogout = async () => {
    await logout();
    setModalOpen(false);
  };

  const handleCancelLogout = () => {
    window.location.href = '/';
  };

  return (
    <>
      <PublicHeader />
      <AuthLayout>
        <div className="flex flex-col items-center justify-center text-center space-y-6 w-full">
          <RegisterFlow />
        </div>
      </AuthLayout>
      <FeedbackModal
        isOpen={modalOpen}
        onClose={handleCancelLogout}
        title="Sair da Conta"
        message="Você gostaria de criar uma nova conta? Para isso você precisa sair da sua conta primeiro. Deseja sair da conta?"
        confirmText="Sair da Conta"
        cancelText="Cancelar"
        onConfirm={handleConfirmLogout}
        onCancel={handleCancelLogout}
      />
    </>
  );
}
