'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import axios from 'axios';
import { apiErrorMessage } from '@/lib/http-error';
import { AdminPageHeader } from '@/features/admin/components/AdminPageHeader';
import { ConfirmDialog } from '@/features/admin/components/ConfirmDialog';
import { PackagingForm, PackagingFormValues } from '@/features/admin/components/PackagingForm';
import { RoughCard } from '@/reusable/ui/RoughCard';
import { appToast } from '@/lib/toast';

export default function NewPackagingPage() {
  const router = useRouter();
  const [pendingData, setPendingData] = useState<PackagingFormValues | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleFormSubmit = (data: PackagingFormValues) => {
    setPendingData(data);
  };

  const handleConfirm = async () => {
    if (!pendingData) return;
    setIsSubmitting(true);
    try {
      await axios.post('/api/admin/packaging', pendingData);
      appToast.success('Embalagem criada com sucesso.');
      router.push('/admin/packaging');
    } catch (err: unknown) {
      appToast.error(apiErrorMessage(err, 'Erro ao criar embalagem.'));
      setPendingData(null);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <AdminPageHeader title="Nova Embalagem" backHref="/admin/packaging" />

      <RoughCard className="p-8">
        <PackagingForm onSubmit={handleFormSubmit} submitLabel="Salvar Embalagem" />
      </RoughCard>

      <ConfirmDialog
        isOpen={!!pendingData}
        onClose={() => setPendingData(null)}
        onConfirm={handleConfirm}
        title="Criar embalagem?"
        description="A embalagem ficará disponível para o solver de empacotamento imediatamente, se marcada como ativa."
        confirmText={isSubmitting ? 'Salvando...' : 'Confirmar'}
      />
    </div>
  );
}
