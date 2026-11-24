'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { AdminPageHeader } from '@/features/admin/components/AdminPageHeader';
import { ConfirmDialog } from '@/features/admin/components/ConfirmDialog';
import { ProductForm, ProductFormValues } from '@/features/admin/components/ProductForm';
import { ActiveCategoryGuard } from '@/features/admin/components/ActiveCategoryGuard';
import { RoughCard } from '@/reusable/ui/RoughCard';
import { appToast } from '@/lib/toast';
import { createAdminProduct } from '@/features/admin/hooks/useAdminProducts';

export default function NewProductPage() {
  const router = useRouter();
  const [pendingData, setPendingData] = useState<ProductFormValues | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formKey, setFormKey] = useState(0);

  const handleFormSubmit = (data: ProductFormValues) => {
    setPendingData(data);
  };

  const handleConfirm = async () => {
    if (!pendingData || isSubmitting) return;
    setIsSubmitting(true);
    try {
      await createAdminProduct(pendingData);
      appToast.success('Produto criado com sucesso.');
      setPendingData(null);
      setFormKey((k) => k + 1);
      router.push('/admin/products');
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Erro ao criar produto.';
      appToast.error(message);
      setPendingData(null);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <AdminPageHeader
        title="Novo Produto"
        backHref="/admin/products"
        backLabel="Produtos"
      />

      <RoughCard className="p-4 md:p-8">
        <ActiveCategoryGuard>
          {(categories) => (
            <ProductForm
              key={formKey}
              categories={categories}
              onSubmit={handleFormSubmit}
              submitLabel="Salvar Produto"
            />
          )}
        </ActiveCategoryGuard>
      </RoughCard>

      <ConfirmDialog
        isOpen={!!pendingData}
        onClose={() => setPendingData(null)}
        onConfirm={handleConfirm}
        title="Criar produto?"
        description="Confirme para salvar o novo produto no catálogo."
        confirmText={isSubmitting ? 'Salvando...' : 'Confirmar'}
      />
    </div>
  );
}
