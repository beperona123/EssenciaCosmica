'use client';
import { useCallback, useState, useEffect } from 'react';
import { useRouter, useParams } from 'next/navigation';
import Link from 'next/link';
import { AdminPageHeader } from '@/features/admin/components/AdminPageHeader';
import { ConfirmDialog } from '@/features/admin/components/ConfirmDialog';
import { ProductForm, ProductFormValues, type CategoryOption } from '@/features/admin/components/ProductForm';
import { ActiveCategoryGuard } from '@/features/admin/components/ActiveCategoryGuard';
import { ProductMediaSection } from '@/features/admin/components/ProductMediaSection';
import { StatusBadge } from '@/features/admin/components/StatusBadge';
import { RoughCard } from '@/reusable/ui/RoughCard';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { appToast } from '@/lib/toast';
import { AdminProductEditSkeleton } from '@/reusable/skeleton/AdminSkeletons';
import { Skeleton } from '@/reusable/skeleton/Skeleton';
import {
  AdminProductDetail,
  fetchAdminProduct,
  updateAdminProduct,
} from '@/features/admin/hooks/useAdminProducts';

/**
 * The select offers the active categories; a product whose own category was
 * deactivated after assignment keeps it as an extra, clearly-labelled option
 * so it can still be re-saved unchanged (product-categories design D2).
 */
function withCurrentCategory(active: CategoryOption[], current: AdminProductDetail['category']): CategoryOption[] {
  if (active.some((c) => c.id === current.id)) return active;
  return [...active, { id: current.id, name: `${current.name} (inativa)` }];
}

export default function EditProductPage() {
  const router = useRouter();
  const params = useParams();
  const id = params.id as string;

  const [product, setProduct] = useState<AdminProductDetail | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isError, setIsError] = useState(false);

  const [pendingData, setPendingData] = useState<ProductFormValues | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    setIsError(false);
    try {
      setProduct(await fetchAdminProduct(id));
    } catch {
      setIsError(true);
    } finally {
      setIsLoading(false);
    }
  }, [id]);

  useEffect(() => {
    // Fetching the product on mount / id change is an approved effect use.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const handleFormSubmit = (data: ProductFormValues) => {
    setPendingData(data);
  };

  const handleConfirm = async () => {
    if (!pendingData || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const updated = await updateAdminProduct(id, pendingData);
      appToast.success('Produto atualizado com sucesso.');
      // update local state so media/batches are preserved
      setProduct((prev) => prev ? { ...prev, ...updated } : null);
      setPendingData(null);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Erro ao atualizar produto.';
      appToast.error(message);
      setPendingData(null);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) {
    return <AdminProductEditSkeleton />;
  }

  if (isError || !product) {
    return (
      <div className="space-y-6">
        <AdminPageHeader title="Produto" backHref="/admin/products" />
        <RoughCard className="p-8 text-center">
          <Typography variant="body" color="light-bg" className="text-umber font-medium">
            Não foi possível carregar o produto.
          </Typography>
          <Button
            variant="outline"
            size="sm"
            className="mt-4 text-umber border-umber"
            onClick={() => router.refresh()}
          >
            Tentar novamente
          </Button>
        </RoughCard>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto space-y-8">
      <AdminPageHeader
        title={`Editar: ${product.name}`}
        backHref="/admin/products"
      />

      {/* Product Form */}
      <RoughCard className="p-4 md:p-8">
        <Typography variant="h3" color="light-bg" className="mb-6 text-umber">Informações do Produto</Typography>
        <ActiveCategoryGuard
          fallback={
            <div className="space-y-4" aria-hidden="true">
              {[0, 1, 2, 3].map((idx) => (
                <div key={idx} className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <Skeleton className="h-10 w-full" />
                  <Skeleton className="h-10 w-full" />
                </div>
              ))}
            </div>
          }
        >
          {(categories) => (
            <ProductForm
              categories={withCurrentCategory(categories, product.category)}
              initialData={{
                name: product.name,
                categoryId: product.categoryId,
                subtitle: product.subtitle ?? undefined,
                description: product.description,
                ingredients: product.ingredients ?? undefined,
                volume: product.volume ?? undefined,
                netWeight: product.netWeight ?? undefined,
                ritualGuidance: product.ritualGuidance ?? undefined,
                aromaNotesJson: product.aromaNotesJson ?? undefined,
                ritualPrePhrase: product.ritualPrePhrase ?? undefined,
                ritualPhrase: product.ritualPhrase ?? undefined,
                ritualComplementaryText: product.ritualComplementaryText ?? undefined,
                precautions: product.precautions ?? undefined,
                compositionInci: product.compositionInci ?? undefined,
                weightGrams: product.weightGrams != null ? String(product.weightGrams) : undefined,
                heightMm: product.heightMm != null ? String(product.heightMm) : undefined,
                widthMm: product.widthMm != null ? String(product.widthMm) : undefined,
                lengthMm: product.lengthMm != null ? String(product.lengthMm) : undefined,
                ncm: product.ncm ?? undefined,
                cfop: product.cfop ?? undefined,
                originCode: product.originCode != null ? String(product.originCode) : undefined,
                unidadeComercial: product.unidadeComercial ?? undefined,
              }}
              onSubmit={handleFormSubmit}
              submitLabel="Salvar Alterações"
            />
          )}
        </ActiveCategoryGuard>
      </RoughCard>

      {/* Product Media */}
      <RoughCard className="p-4 md:p-8">
        <ProductMediaSection
          productId={id}
          initialMedia={product.productMedia}
        />
      </RoughCard>

      {/* Batches */}
      <RoughCard className="p-4 md:p-8">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <Typography variant="h3" color="light-bg" className="text-umber">Lotes</Typography>
          <Link href={`/admin/batches/new?productId=${id}`}>
            <Button variant="outline" size="sm" className="text-umber border-umber">
              + Novo Lote
            </Button>
          </Link>
        </div>

        {product.batches.length === 0 ? (
          <Typography as="p" variant="body" color="light-bg" className="text-sm text-umber/75">
            Nenhum lote cadastrado.
          </Typography>
        ) : (
          <div className="space-y-2">
            {product.batches.map((batch) => (
              <Link key={batch.id} href={`/admin/batches/${batch.id}`}>
                <div className="flex flex-wrap items-center justify-between gap-2 border border-umber rounded-lg px-4 py-3 bg-surface hover:bg-surface-container/10 transition-colors cursor-pointer">
                  <div className="flex items-center gap-4">
                    <StatusBadge status={batch.status} />
                    <div>
                      <Typography as="p" variant="body" color="light-bg" className="text-sm text-umber font-medium">
                        {`${batch.availableQuantity} / ${batch.totalQuantity} unidades`}
                      </Typography>
                      <Typography as="p" variant="body" color="light-bg" className="text-xs text-umber/75">
                        {`Preço: R$ ${Number(batch.regularPrice).toFixed(2)}${batch.preSalePrice ? ` · Pré-venda: R$ ${Number(batch.preSalePrice).toFixed(2)}` : ''
                          }`}
                      </Typography>
                    </div>
                  </div>
                  <Typography as="span" variant="body" color="light-bg" className="text-xs text-umber/75">
                    Editar →
                  </Typography>
                </div>
              </Link>
            ))}
          </div>
        )}
      </RoughCard>

      <ConfirmDialog
        isOpen={!!pendingData}
        onClose={() => setPendingData(null)}
        onConfirm={handleConfirm}
        title="Salvar alterações?"
        description="Confirme para salvar todas as alterações neste produto."
        confirmText={isSubmitting ? 'Salvando...' : 'Confirmar'}
      />
    </div>
  );
}
