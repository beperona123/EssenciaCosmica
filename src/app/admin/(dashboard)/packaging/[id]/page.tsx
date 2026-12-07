'use client';
import { useState, useEffect } from 'react';
import { useParams } from 'next/navigation';
import axios from 'axios';
import '@/lib/httpClient';
import { apiErrorMessage } from '@/lib/httpError';
import { AdminPageHeader } from '@/features/admin/components/AdminPageHeader';
import { ConfirmDialog } from '@/features/admin/components/ConfirmDialog';
import { PackagingForm, PackagingFormValues } from '@/features/admin/components/PackagingForm';
import { PackagingOverridesSection } from '@/features/admin/components/PackagingOverridesSection';
import { RoughCard } from '@/reusable/ui/RoughCard';
import { Typography } from '@/reusable/ui/typography';
import { appToast } from '@/lib/toast';
import { AdminPackagingEditSkeleton } from '@/reusable/skeleton/AdminSkeletons';

interface Product {
  id: string;
  name: string;
}

interface Override {
  id: string;
  productId: string;
  fits: boolean;
  maxQuantity: number | null;
}

interface PackagingOption {
  id: string;
  name: string;
  innerHeightMm: number;
  innerWidthMm: number;
  innerLengthMm: number;
  maxWeightGrams: number;
  emptyWeightGrams: number;
  isActive: boolean;
  sortOrder: number;
  productOverrides: Override[];
}

export default function EditPackagingPage() {
  const params = useParams();
  const id = params.id as string;

  const [option, setOption] = useState<PackagingOption | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isError, setIsError] = useState(false);

  const [pendingData, setPendingData] = useState<PackagingFormValues | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    // Fetching data on mount is an approved effect use.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIsLoading(true);
    Promise.all([
      axios.get(`/api/admin/packaging/${id}`),
      axios.get('/api/admin/products', { params: { limit: 200 } }),
    ])
      .then(([packagingRes, productsRes]) => {
        setOption(packagingRes.data.data);
        setProducts(productsRes.data.data ?? []);
      })
      .catch(() => setIsError(true))
      .finally(() => setIsLoading(false));
  }, [id]);

  const handleFormSubmit = (data: PackagingFormValues) => {
    setPendingData(data);
  };

  const handleSaveConfirm = async () => {
    if (!pendingData || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const res = await axios.patch(`/api/admin/packaging/${id}`, pendingData);
      setOption((prev) => (prev ? { ...prev, ...res.data.data } : prev));
      appToast.success('Embalagem atualizada com sucesso.');
      setPendingData(null);
    } catch (err: unknown) {
      appToast.error(apiErrorMessage(err, 'Erro ao salvar embalagem.'));
      setPendingData(null);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) return <AdminPackagingEditSkeleton />;
  if (isError || !option) {
    return (
      <RoughCard className="p-8 text-center">
        <Typography variant="body" color="light-bg" className="text-error">Embalagem não encontrada.</Typography>
      </RoughCard>
    );
  }

  return (
    <div className="max-w-3xl mx-auto space-y-8">
      <AdminPageHeader
        title={`Embalagem — ${option.name}`}
        backHref="/admin/packaging"
        backLabel="Embalagens"
      />

      <RoughCard className="p-4 md:p-8">
        <Typography variant="h3" color="light-bg" className="mb-6 text-umber">Dados da Embalagem</Typography>
        <PackagingForm
          initialData={option}
          onSubmit={handleFormSubmit}
          submitLabel="Salvar Alterações"
        />
      </RoughCard>

      <RoughCard className="p-4 md:p-8">
        <PackagingOverridesSection
          packagingOptionId={option.id}
          initialOverrides={option.productOverrides}
          products={products}
        />
      </RoughCard>

      <ConfirmDialog
        isOpen={!!pendingData}
        onClose={() => setPendingData(null)}
        onConfirm={handleSaveConfirm}
        title="Salvar alterações?"
        description="Confirme para atualizar os dados desta embalagem."
        confirmText={isSubmitting ? 'Salvando...' : 'Confirmar'}
      />
    </div>
  );
}
