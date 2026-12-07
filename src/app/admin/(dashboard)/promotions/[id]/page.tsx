'use client';
import { useState, useEffect } from 'react';
import { useRouter, useParams } from 'next/navigation';
import axios from 'axios';
import '@/lib/httpClient';
import { apiErrorMessage } from '@/lib/httpError';
import { AdminPageHeader } from '@/features/admin/components/AdminPageHeader';
import { ConfirmDialog } from '@/features/admin/components/ConfirmDialog';
import { PromotionForm, PromotionFormValues } from '@/features/admin/components/PromotionForm';
import { RoughCard } from '@/reusable/ui/RoughCard';
import { Typography } from '@/reusable/ui/typography';
import { appToast } from '@/lib/toast';
import { AdminFormPageSkeleton } from '@/reusable/skeleton/AdminSkeletons';

interface Promotion {
  id: string;
  name: string;
  code: string | null;
  isAutomatic: boolean;
  discountType: 'PERCENTAGE' | 'FIXED';
  value: number;
  targetType: 'CART_TOTAL' | 'SPECIFIC_PRODUCT';
  targetProductId: string | null;
  minimumSubtotal: number | null;
  minimumQuantity: number | null;
  usageLimit: number | null;
  usageLimitPerUser: number | null;
  stackable: boolean;
  isActive: boolean;
  expirationDate: string | null;
}

interface Product { id: string; name: string; }

export default function EditPromotionPage() {
  const router = useRouter();
  const params = useParams();
  const id = params.id as string;

  const [promotion, setPromotion] = useState<Promotion | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const [pendingData, setPendingData] = useState<PromotionFormValues | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    Promise.all([
      axios.get(`/api/admin/promotions/${id}`).then((r) => r.data),
      axios.get('/api/admin/products', { params: { limit: 200 } }).then((r) => r.data),
    ]).then(([promo, prods]) => {
      setPromotion(promo.data);
      setProducts(prods.data ?? []);
    }).catch(() => {}).finally(() => setIsLoading(false));
  }, [id]);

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
      await axios.patch(`/api/admin/promotions/${id}`, payload);
      appToast.success('Promoção atualizada com sucesso.');
      setPendingData(null);
      router.push('/admin/promotions');
    } catch (err: unknown) {
      appToast.error(apiErrorMessage(err, 'Erro ao atualizar promoção.'));
      setPendingData(null);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) return <AdminFormPageSkeleton label="Carregando promoção" />;
  if (!promotion) {
    return (
      <RoughCard className="p-8 text-center">
        <Typography variant="body" color="light-bg" className="text-error">Promoção não encontrada.</Typography>
      </RoughCard>
    );
  }

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <AdminPageHeader title={`Editar: ${promotion.name}`} backHref="/admin/promotions" />
      <RoughCard className="p-4 md:p-8">
        <PromotionForm
          products={products}
          initialData={{
            name: promotion.name,
            isAutomatic: promotion.isAutomatic,
            code: promotion.code ?? '',
            discountType: promotion.discountType,
            value: Number(promotion.value),
            targetType: promotion.targetType,
            targetProductId: promotion.targetProductId ?? '',
            minimumSubtotal: promotion.minimumSubtotal != null ? String(promotion.minimumSubtotal) : '',
            minimumQuantity: promotion.minimumQuantity != null ? String(promotion.minimumQuantity) : '',
            usageLimit: promotion.usageLimit != null ? String(promotion.usageLimit) : '',
            usageLimitPerUser: promotion.usageLimitPerUser != null ? String(promotion.usageLimitPerUser) : '',
            stackable: promotion.stackable,
            isActive: promotion.isActive,
            expirationDate: promotion.expirationDate ?? '',
          }}
          onSubmit={setPendingData}
          submitLabel="Salvar Alterações"
        />
      </RoughCard>
      <ConfirmDialog
        isOpen={!!pendingData}
        onClose={() => setPendingData(null)}
        onConfirm={handleConfirm}
        title="Salvar alterações?"
        description="Confirme para atualizar esta promoção."
        confirmText={isSubmitting ? 'Salvando...' : 'Confirmar'}
      />
    </div>
  );
}
