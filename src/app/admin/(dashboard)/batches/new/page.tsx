'use client';
import { useState, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import axios from 'axios';
import '@/lib/httpClient';
import { apiErrorMessage } from '@/lib/httpError';
import { AdminPageHeader } from '@/features/admin/components/AdminPageHeader';
import { ConfirmDialog } from '@/features/admin/components/ConfirmDialog';
import { BatchForm, BatchFormValues } from '@/features/admin/components/BatchForm';
import { RoughCard } from '@/reusable/ui/RoughCard';
import { appToast } from '@/lib/toast';

interface Product { id: string; name: string; }

export default function NewBatchPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const preselectedProductId = searchParams.get('productId') ?? '';

  const [products, setProducts] = useState<Product[]>([]);
  const [pendingData, setPendingData] = useState<BatchFormValues | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formKey, setFormKey] = useState(0);

  useEffect(() => {
    axios.get('/api/admin/products', { params: { limit: 200 } })
      .then((res) => setProducts(res.data.data ?? []))
      .catch(() => {});
  }, []);

  const handleFormSubmit = (data: BatchFormValues) => {
    setPendingData(data);
  };

  const handleConfirm = async () => {
    if (!pendingData || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const payload = {
        ...pendingData,
        preSalePrice: pendingData.preSalePrice ? parseFloat(pendingData.preSalePrice) : null,
        launchDate: pendingData.launchDate ? new Date(pendingData.launchDate).toISOString() : null,
      };
      await axios.post('/api/admin/batches', payload);
      appToast.success('Lote criado com sucesso.');
      setPendingData(null);
      setFormKey((k) => k + 1);
      router.push('/admin/batches');
    } catch (err: unknown) {
      appToast.error(apiErrorMessage(err, 'Erro ao criar lote.'));
      setPendingData(null);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <AdminPageHeader title="Novo Lote" backHref="/admin/batches" />

      <RoughCard className="p-4 md:p-8">
        <BatchForm
          key={formKey}
          products={products}
          initialData={{ productId: preselectedProductId, status: 'DRAFT' }}
          onSubmit={handleFormSubmit}
          submitLabel="Salvar Lote"
        />
      </RoughCard>

      <ConfirmDialog
        isOpen={!!pendingData}
        onClose={() => setPendingData(null)}
        onConfirm={handleConfirm}
        title="Criar lote?"
        description="O lote será criado como Rascunho e não aparecerá no storefront até ser publicado."
        confirmText={isSubmitting ? 'Salvando...' : 'Confirmar'}
      />
    </div>
  );
}
