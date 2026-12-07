'use client';
import { useState, useEffect } from 'react';
import { useParams } from 'next/navigation';
import axios from 'axios';
import '@/lib/httpClient';
import { apiErrorMessage } from '@/lib/httpError';
import { AdminPageHeader } from '@/features/admin/components/AdminPageHeader';
import { ConfirmDialog } from '@/features/admin/components/ConfirmDialog';
import { BatchForm, BatchFormValues } from '@/features/admin/components/BatchForm';
import { StatusBadge } from '@/features/admin/components/StatusBadge';
import { RoughCard } from '@/reusable/ui/RoughCard';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { appToast } from '@/lib/toast';
import { AdminBatchEditSkeleton } from '@/reusable/skeleton/AdminSkeletons';

interface Batch {
  id: string;
  productId: string;
  totalQuantity: number;
  availableQuantity: number;
  preSalePrice: number | null;
  regularPrice: number;
  launchDate: string | null;
  status: string;
  product?: { id: string; name: string };
}

const STATUS_FLOW: Record<string, string> = {
  DRAFT: 'PRE_SALE',
  PRE_SALE: 'ACTIVE',
  ACTIVE: 'SOLD_OUT',
};

const PUBLISH_LABELS: Record<string, string> = {
  DRAFT: 'Publicar lote (→ Pré-venda)',
  PRE_SALE: 'Colocar à venda (→ Ativo)',
  ACTIVE: 'Marcar como Esgotado',
};

export default function EditBatchPage() {
  const params = useParams();
  const id = params.id as string;

  const [batch, setBatch] = useState<Batch | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isError, setIsError] = useState(false);

  const [pendingData, setPendingData] = useState<BatchFormValues | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [confirmPublish, setConfirmPublish] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);

  useEffect(() => {
    // Resets the loading flag when `id` changes without a remount (navigating
    // between two batch edit pages client-side); there's no external-system
    // subscription to wrap this in — it's kicking off, not reacting to, the fetch.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIsLoading(true);
    axios.get(`/api/admin/batches/${id}`)
      .then((res) => setBatch(res.data.data))
      .catch(() => setIsError(true))
      .finally(() => setIsLoading(false));
  }, [id]);

  const handleFormSubmit = (data: BatchFormValues) => {
    setPendingData(data);
  };

  const handleSaveConfirm = async () => {
    if (!pendingData || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const payload = {
        ...pendingData,
        preSalePrice: pendingData.preSalePrice ? parseFloat(pendingData.preSalePrice) : null,
        launchDate: pendingData.launchDate ? new Date(pendingData.launchDate).toISOString() : null,
      };
      const res = await axios.patch(`/api/admin/batches/${id}`, payload);
      setBatch((prev) => ({ ...prev!, ...res.data.data }));
      appToast.success('Lote atualizado com sucesso.');
      setPendingData(null);
    } catch (err: unknown) {
      appToast.error(apiErrorMessage(err, 'Erro ao salvar lote.'));
      setPendingData(null);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePublishConfirm = async () => {
    if (!batch || isPublishing) return;
    const nextStatus = STATUS_FLOW[batch.status];
    if (!nextStatus) return;
    setIsPublishing(true);
    try {
      const res = await axios.patch(`/api/admin/batches/${id}`, { status: nextStatus });
      setBatch((prev) => ({ ...prev!, status: res.data.data.status }));
      appToast.success('Status do lote atualizado.');
      setConfirmPublish(false);
    } catch (err: unknown) {
      appToast.error(apiErrorMessage(err, 'Erro ao atualizar status.'));
    } finally {
      setIsPublishing(false);
    }
  };

  if (isLoading) return <AdminBatchEditSkeleton />;
  if (isError || !batch) {
    return (
      <RoughCard className="p-8 text-center">
        <Typography variant="body" color="light-bg" className="text-error">Lote não encontrado.</Typography>
      </RoughCard>
    );
  }

  const canAdvance = !!STATUS_FLOW[batch.status];

  return (
    <div className="max-w-3xl mx-auto space-y-8">
      <AdminPageHeader
        title={`Lote — ${batch.product?.name ?? ''}`}
        backHref="/admin/batches"
        backLabel="Lotes"
      />

      {/* Status + Publish action */}
      <RoughCard className="p-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Typography variant="body" color="light-bg" className="text-sm font-medium text-umber">Status atual:</Typography>
            <StatusBadge status={batch.status} />
          </div>
          {canAdvance && (
            <Button
              variant="default"
              size="sm"
              onClick={() => setConfirmPublish(true)}
            >
              {PUBLISH_LABELS[batch.status]}
            </Button>
          )}
        </div>
      </RoughCard>

      {/* Edit form */}
      <RoughCard className="p-4 md:p-8">
        <Typography variant="h3" color="light-bg" className="mb-6 text-umber">Dados do Lote</Typography>
        <BatchForm
          products={batch.product ? [{ id: batch.product.id, name: batch.product.name }] : []}
          initialData={{
            productId: batch.productId,
            totalQuantity: batch.totalQuantity,
            availableQuantity: batch.availableQuantity,
            preSalePrice: batch.preSalePrice != null ? String(batch.preSalePrice) : '',
            regularPrice: Number(batch.regularPrice),
            launchDate: batch.launchDate ?? undefined,
            status: batch.status as BatchFormValues['status'],
          }}
          onSubmit={handleFormSubmit}
          submitLabel="Salvar Alterações"
          disableProductSelect
        />
      </RoughCard>

      {/* Confirm save */}
      <ConfirmDialog
        isOpen={!!pendingData}
        onClose={() => setPendingData(null)}
        onConfirm={handleSaveConfirm}
        title="Salvar alterações?"
        description="Confirme para atualizar os dados deste lote."
        confirmText={isSubmitting ? 'Salvando...' : 'Confirmar'}
      />

      {/* Confirm publish */}
      <ConfirmDialog
        isOpen={confirmPublish}
        onClose={() => setConfirmPublish(false)}
        onConfirm={handlePublishConfirm}
        title={PUBLISH_LABELS[batch.status] ?? 'Publicar lote?'}
        description="Esta ação irá alterar a visibilidade do lote no storefront."
        confirmText={isPublishing ? 'Atualizando...' : 'Confirmar'}
      />
    </div>
  );
}
