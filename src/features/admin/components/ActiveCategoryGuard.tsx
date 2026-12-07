'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { FeedbackModal } from '@/reusable/ui/FeedbackModal';
import { Typography } from '@/reusable/ui/typography';
import { fetchAdminCategories } from '@/features/admin/hooks/useAdminCategories';
import type { CategoryOption } from '@/features/admin/components/ProductForm';

interface ActiveCategoryGuardProps {
  children: (categories: CategoryOption[]) => React.ReactNode;
  fallback?: React.ReactNode;
}

type GuardState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; categories: CategoryOption[] };

/**
 * Gates product management on at least one active `Category` existing
 * (admin-products spec, "Product management requires at least one active
 * category"). With none, it shows an explanatory modal pointing to
 * `/admin/categories` and never renders its children — so the product
 * create/edit form, which would have no valid category to offer, is not shown.
 * Otherwise it hands the active categories to its children (the form's select).
 */
export function ActiveCategoryGuard({ children, fallback }: ActiveCategoryGuardProps) {
  const router = useRouter();
  const [state, setState] = useState<GuardState>({ status: 'loading' });

  const load = useCallback(async () => {
    setState({ status: 'loading' });
    try {
      const categories = await fetchAdminCategories(true);
      setState({ status: 'ready', categories: categories.map(({ id, name }) => ({ id, name })) });
    } catch {
      setState({ status: 'error' });
    }
  }, []);

  useEffect(() => {
    // Fetching data on mount is an approved effect use.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  if (state.status === 'loading') {
    if (fallback) return <>{fallback}</>;
    return (
      <Typography variant="body" color="light-bg" className="text-umber/75">
        Carregando categorias...
      </Typography>
    );
  }

  if (state.status === 'error') {
    return (
      <div className="flex flex-col items-center gap-2 py-6">
        <Typography variant="body" color="light-bg" className="text-error">
          Erro ao carregar categorias.
        </Typography>
        <button onClick={load} className="cursor-pointer underline hover:opacity-80">
          <Typography as="span" variant="label" color="light-bg" className="text-sm text-umber normal-case tracking-normal">
            Tentar novamente
          </Typography>
        </button>
      </div>
    );
  }

  if (state.categories.length === 0) {
    return (
      <FeedbackModal
        isOpen
        onClose={() => router.push('/admin')}
        title="Nenhuma categoria ativa"
        message="Para gerenciar produtos, é preciso ter ao menos uma categoria ativa. Crie uma categoria (ou reative uma existente) antes de continuar."
        onConfirm={() => router.push('/admin/categories')}
        onCancel={() => router.push('/admin')}
        confirmText="Ir para Categorias"
        cancelText="Voltar ao painel"
      />
    );
  }

  return <>{children(state.categories)}</>;
}
