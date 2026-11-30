'use client';
import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import axios from 'axios';
import '@/lib/httpClient';
import { apiErrorMessage } from '@/lib/httpError';
import { AdminPageHeader } from '@/features/admin/components/AdminPageHeader';
import { ConfirmDialog } from '@/features/admin/components/ConfirmDialog';
import { PromotionForm, PromotionFormValues } from '@/features/admin/components/PromotionForm';
import { RoughCard } from '@/reusable/ui/RoughCard';
import { appToast } from '@/lib/toast';

interface Product { id: string; name: string; }

export default function NewPromotionPage() {
  const router = useRouter();
  const [products, setProducts] = useState<Product[]>([]);
  const [pendingData, setPendingData] = useState<PromotionFormValues | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formKey, setFormKey] = useState(0);

  useEffect(() => {
    axios.get('/api/admin/products', { params: { limit: 200 } })
      .then((res) => setProducts(res.data.data ?? []))
      .catch(() => {});
  }, []);

  const handleFormSubmit = (data: PromotionFormValues) => {
    setPendingData(data);
  };

  const handleConfirm = async () => {
    if (!pendingData || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const payload = {
        ...pendingData,
        value: Number(pendingData.value),
        minimumSubtotal: pendingData.minimumSubtotal ? parseFloat(pendingData.minimumSubtotal) : null,
        minimumQuantity: pendingData.minimumQuantity ? parseInt(pendingData.minimumQuantity, 10) : null,
        usageLimit: pendingData.usageLimit ? parseInt(pendingData.usageLimit, 10) : null,
        usageLimitPerUser: pendingData.usageLimitPerUser ? parseInt(pendingData.usageLimitPerUser, 10) : null,
        targetProductId: pendingData.targetProductId || null,
        expirationDate: pendingData.expirationDate ? new Date(pendingData.expirationDate).toISOString() : null,
        code: pendingData.isAutomatic ? null : (pendingData.code || null),
      };
      await axios.post('/api/admin/promotions', payload);
      appToast.success('Promoção criada com sucesso.');
      setPendingData(null);
      setFormKey((k) => k + 1);
      router.push('/admin/promotions');
    } catch (err: unknown) {
      appToast.error(apiErrorMessage(err, 'Erro ao criar promoção.'));
      setPendingData(null);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <AdminPageHeader title="Nova Promoção" backHref="/admin/promotions" />
      <RoughCard className="p-4 md:p-8">
        <PromotionForm key={formKey} products={products} onSubmit={handleFormSubmit} submitLabel="Salvar Promoção" />
      </RoughCard>
      <ConfirmDialog
        isOpen={!!pendingData}
        onClose={() => setPendingData(null)}
        onConfirm={handleConfirm}
        title="Criar promoção?"
        description="Confirme para salvar a nova promoção."
        confirmText={isSubmitting ? 'Salvando...' : 'Confirmar'}
      />
    </div>
  );
}
