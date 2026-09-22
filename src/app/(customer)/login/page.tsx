"use client";

import React from 'react';
import { useRouter } from 'next/navigation';
import { AuthLayout } from '@/features/auth/components/AuthLayout';
import { LoginForm } from '@/features/auth/components/LoginForm';
import { PublicHeader } from '@/reusable/layout/PublicHeader';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { useAuth } from '@/features/auth/providers/AuthProvider';
import { FeedbackModal } from '@/reusable/ui/FeedbackModal';
import { FcGoogle } from 'react-icons/fc';

export default function LoginPage() {
  const router = useRouter();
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

  const handleSuccess = () => {
    router.push('/');
  };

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
          <Typography variant="h1" color="dark-bg" as="h1" className="text-center mb-4 lg:mb-12">
            Entrar
          </Typography>

          <Button
            variant="integration"
            size="integration"
            onClick={() => window.location.href = '/api/auth/google'}
          >
            Login com o Google
            <FcGoogle className="!w-10 !h-10" />
          </Button>

          <div className="flex items-center w-full gap-4 py-2">
            <div className="flex-1 h-px bg-white" />
            <Typography variant="body" color="dark-bg" className="text-xs uppercase tracking-widest">ou</Typography>
            <div className="flex-1 h-px bg-white" />
          </div>

          <LoginForm onSuccess={handleSuccess} />
        </div>
      </AuthLayout>
      <FeedbackModal
        isOpen={modalOpen}
        onClose={handleCancelLogout}
        title="Sair da Conta"
        message="Você está tentando fazer login. Deseja sair da sua conta atual para fazer login em outra?"
        confirmText="Sair da Conta"
        cancelText="Cancelar"
        onConfirm={handleConfirmLogout}
        onCancel={handleCancelLogout}
      />
    </>
  );
}
