import React from 'react';
import { SafeViewTransition } from '@/reusable/motion/SafeViewTransition';
import { PageSkeletonShell, Skeleton, SkeletonText } from './Skeleton';

/** Shared centered header skeleton for admin detail/form pages (`max-w-3xl mx-auto`). */
function AdminBackHeaderSkeleton({ titleWidth = 'w-56' }: { titleWidth?: string }) {
  return (
    <div className="flex flex-col gap-2">
      <Skeleton className="h-4 w-24" />
      <Skeleton className={`h-8 ${titleWidth}`} />
    </div>
  );
}

/** Shared form fields skeleton block used across admin create/edit pages. */
function AdminFormFieldsSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-5">
      {Array.from({ length: rows }).map((_, idx) => (
        <div key={idx} className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-10 w-full" />
          </div>
          <div className="space-y-2">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-10 w-full" />
          </div>
        </div>
      ))}
      <div className="space-y-2">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-24 w-full" />
      </div>
      <div className="flex justify-end gap-3 pt-2">
        <Skeleton className="h-10 w-28" />
        <Skeleton className="h-10 w-36" />
      </div>
    </div>
  );
}

/** Matches Zone 1 ("Ação necessária" + "Pedidos recentes") of `/admin` dashboard. */
export function AdminDashboardActionSkeleton() {
  return (
    <div className="space-y-6" aria-hidden="true">
      <div className="grid gap-4 lg:grid-cols-3">
        {/* Lead StatCard */}
        <div className="lg:col-span-1 rounded-[var(--radius)] border border-umber bg-surface p-6 flex items-center gap-4">
          <Skeleton className="h-14 w-14 shrink-0" />
          <div className="space-y-2 flex-1">
            <Skeleton className="h-10 w-16" />
            <Skeleton className="h-3.5 w-32" />
          </div>
        </div>

        {/* 3 Secondary StatCards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 lg:col-span-2">
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              className="rounded-[var(--radius)] border border-umber bg-surface p-5 flex items-center gap-4"
            >
              <Skeleton className="h-11 w-11 shrink-0" />
              <div className="space-y-2 flex-1">
                <Skeleton className="h-8 w-12" />
                <Skeleton className="h-3.5 w-24" />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Recent Orders Card */}
      <div>
        <div className="mb-3 flex items-center justify-between">
          <Skeleton className="h-4 w-36" />
          <Skeleton className="h-3.5 w-16" />
        </div>
        <div className="rounded-[var(--radius)] border border-umber bg-surface divide-y divide-umber/20 overflow-hidden">
          {[0, 1, 2, 3, 4].map((idx) => (
            <div key={idx} className="flex items-center justify-between px-5 py-3">
              <div className="space-y-1.5">
                <Skeleton className="h-4 w-36" />
                <Skeleton className="h-3 w-28" />
              </div>
              <div className="flex items-center gap-3">
                <Skeleton className="h-4 w-20" />
                <Skeleton className="h-6 w-24 rounded-full" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Matches Zone 2 ("Desempenho": 5 KPI tiles + SalesChart + TopProducts) of `/admin` dashboard. */
export function AdminDashboardPerfSkeleton() {
  return (
    <div className="space-y-6" aria-hidden="true">
      <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-5">
        {[0, 1, 2, 3, 4].map((idx) => (
          <div key={idx} className="rounded-[var(--radius)] border border-umber bg-surface p-4 space-y-2">
            <Skeleton className="h-7 w-24" />
            <Skeleton className="h-3.5 w-20" />
          </div>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2 rounded-[var(--radius)] border border-umber bg-surface p-4 space-y-4">
          <Skeleton className="h-4 w-36" />
          <Skeleton className="h-72 w-full" />
        </div>
        <div className="rounded-[var(--radius)] border border-umber bg-surface p-4 space-y-4">
          <Skeleton className="h-4 w-44" />
          <div className="space-y-4">
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="space-y-2">
                <div className="flex justify-between gap-2">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-4 w-20" />
                </div>
                <Skeleton className="h-2 w-full rounded-full" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Matches `/admin/products` while `ActiveCategoryGuard` resolves before the list mounts. */
export function AdminProductsListSkeleton({ label = 'Carregando produtos' }: { label?: string }) {
  return (
    <PageSkeletonShell label={label} className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <Skeleton className="h-9 w-36" />
        <Skeleton className="h-10 w-36" />
      </div>
      <Skeleton className="h-10 w-full max-w-sm" />
      <div className="bg-surface rounded-[var(--radius)] border border-umber overflow-hidden">
        <div className="grid grid-cols-4 gap-4 px-4 py-3 border-b border-umber/20">
          {[0, 1, 2, 3].map((idx) => (
            <Skeleton key={idx} className="h-4 w-24" />
          ))}
        </div>
        <div className="divide-y divide-umber/15">
          {[0, 1, 2, 3, 4].map((rowIdx) => (
            <div key={rowIdx} className="grid grid-cols-4 gap-4 px-4 py-3.5 items-center">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-4 w-28" />
              <div className="flex gap-2">
                <Skeleton className="h-8 w-16" />
                <Skeleton className="h-8 w-16" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </PageSkeletonShell>
  );
}

/** Matches `/admin/orders/[id]` (`max-w-3xl mx-auto` single-column stack of 6 cards). */
export function AdminOrderDetailSkeleton({ label = 'Carregando pedido' }: { label?: string }) {
  return (
    <SafeViewTransition exit="ec-vt-skeleton" default="none">
      <PageSkeletonShell label={label} className="max-w-3xl mx-auto space-y-6">
        <AdminBackHeaderSkeleton titleWidth="w-48" />

        {/* Status + Update card */}
        <div className="rounded-[var(--radius)] border border-umber bg-surface p-6 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Skeleton className="h-4 w-14" />
            <Skeleton className="h-6 w-28 rounded-full" />
          </div>
          <div className="flex items-center gap-2">
            <Skeleton className="h-10 w-44" />
            <Skeleton className="h-9 w-24" />
          </div>
        </div>

        {/* Informações card */}
        <div className="rounded-[var(--radius)] border border-umber bg-surface p-6 space-y-4">
          <Skeleton className="h-6 w-32" />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-y-3 gap-x-6">
            {[0, 1, 2, 3, 4, 5].map((idx) => (
              <React.Fragment key={idx}>
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-4 w-44" />
              </React.Fragment>
            ))}
          </div>
        </div>

        {/* Nota Fiscal card */}
        <div className="rounded-[var(--radius)] border border-umber bg-surface p-6 space-y-3">
          <Skeleton className="h-6 w-28" />
          <SkeletonText lines={2} className="max-w-md" />
          <Skeleton className="h-9 w-28" />
        </div>

        {/* Envio card */}
        <div className="rounded-[var(--radius)] border border-umber bg-surface p-6 space-y-3">
          <Skeleton className="h-6 w-20" />
          <SkeletonText lines={3} className="max-w-lg" />
        </div>

        {/* Itens card */}
        <div className="rounded-[var(--radius)] border border-umber bg-surface p-6 space-y-3">
          <Skeleton className="h-6 w-16" />
          {[0, 1].map((idx) => (
            <div key={idx} className="flex justify-between gap-4 pb-2 border-b border-umber/20 last:border-b-0">
              <Skeleton className="h-4 w-48" />
              <Skeleton className="h-4 w-24" />
            </div>
          ))}
        </div>

        {/* Histórico de Status card */}
        <div className="rounded-[var(--radius)] border border-umber bg-surface p-6 space-y-3">
          <Skeleton className="h-6 w-44" />
          {[0, 1, 2].map((idx) => (
            <div key={idx} className="flex items-center gap-3">
              <Skeleton className="h-2.5 w-2.5 rounded-full" />
              <Skeleton className="h-6 w-28 rounded-full" />
              <Skeleton className="h-3.5 w-32" />
            </div>
          ))}
        </div>
      </PageSkeletonShell>
    </SafeViewTransition>
  );
}

/** Matches `/admin/products/[id]` (`max-w-3xl mx-auto`: form card + media card + batches card). */
export function AdminProductEditSkeleton({ label = 'Carregando produto' }: { label?: string }) {
  return (
    <SafeViewTransition exit="ec-vt-skeleton" default="none">
      <PageSkeletonShell label={label} className="max-w-3xl mx-auto space-y-8">
        <AdminBackHeaderSkeleton titleWidth="w-64" />

        {/* Product Form Card */}
        <div className="rounded-[var(--radius)] border border-umber/40 bg-surface p-4 md:p-8 space-y-6">
          <Skeleton className="h-6 w-52" />
          <AdminFormFieldsSkeleton rows={5} />
        </div>

        {/* Product Media Card */}
        <div className="rounded-[var(--radius)] border border-umber/40 bg-surface p-4 md:p-8 space-y-4">
          <Skeleton className="h-6 w-40" />
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
            {[0, 1, 2].map((idx) => (
              <Skeleton key={idx} className="aspect-square w-full" />
            ))}
          </div>
        </div>

        {/* Batches Card */}
        <div className="rounded-[var(--radius)] border border-umber/40 bg-surface p-4 md:p-8 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <Skeleton className="h-6 w-20" />
            <Skeleton className="h-9 w-28" />
          </div>
          {[0, 1].map((idx) => (
            <div
              key={idx}
              className="flex items-center justify-between gap-4 border border-umber/40 rounded-[var(--radius)] px-4 py-3"
            >
              <div className="flex items-center gap-4">
                <Skeleton className="h-6 w-20 rounded-full" />
                <div className="space-y-1.5">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-3 w-40" />
                </div>
              </div>
              <Skeleton className="h-4 w-14" />
            </div>
          ))}
        </div>
      </PageSkeletonShell>
    </SafeViewTransition>
  );
}

/** Matches `/admin/products/new`, `/admin/promotions/new`, `/admin/promotions/[id]`, `/admin/batches/new`, `/admin/packaging/new`. */
export function AdminFormPageSkeleton({
  label = 'Carregando…',
  rows = 4,
}: {
  label?: string;
  rows?: number;
}) {
  return (
    <SafeViewTransition exit="ec-vt-skeleton" default="none">
      <PageSkeletonShell label={label} className="max-w-3xl mx-auto space-y-6">
        <AdminBackHeaderSkeleton titleWidth="w-52" />
        <div className="rounded-[var(--radius)] border border-umber/40 bg-surface p-4 md:p-8">
          <AdminFormFieldsSkeleton rows={rows} />
        </div>
      </PageSkeletonShell>
    </SafeViewTransition>
  );
}

/** Matches `/admin/users/[id]` (`max-w-3xl mx-auto`: Profile + Address + Orders cards). */
export function AdminUserDetailSkeleton({ label = 'Carregando cliente' }: { label?: string }) {
  return (
    <SafeViewTransition exit="ec-vt-skeleton" default="none">
      <PageSkeletonShell label={label} className="max-w-3xl mx-auto space-y-6">
        <AdminBackHeaderSkeleton titleWidth="w-52" />

        {/* Profile card */}
        <div className="rounded-[var(--radius)] border border-umber bg-surface p-6 space-y-4">
          <Skeleton className="h-6 w-44" />
          <div className="grid grid-cols-2 gap-y-3 gap-x-6">
            {[0, 1, 2, 3, 4].map((idx) => (
              <React.Fragment key={idx}>
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-4 w-44" />
              </React.Fragment>
            ))}
          </div>
        </div>

        {/* Main Address card */}
        <div className="rounded-[var(--radius)] border border-umber bg-surface p-6 space-y-3">
          <Skeleton className="h-6 w-40" />
          <SkeletonText lines={3} className="max-w-md" />
        </div>

        {/* Orders card */}
        <div className="rounded-[var(--radius)] border border-umber bg-surface p-6 space-y-3">
          <Skeleton className="h-6 w-28" />
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              className="flex items-center justify-between border border-umber/40 rounded-[var(--radius)] px-4 py-3"
            >
              <div className="space-y-1.5">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-3 w-20" />
              </div>
              <div className="flex items-center gap-3">
                <Skeleton className="h-4 w-20" />
                <Skeleton className="h-6 w-24 rounded-full" />
              </div>
            </div>
          ))}
        </div>
      </PageSkeletonShell>
    </SafeViewTransition>
  );
}

/** Matches `/admin/batches/[id]` (`max-w-3xl mx-auto`: Status/Publish card + BatchForm card). */
export function AdminBatchEditSkeleton({ label = 'Carregando lote' }: { label?: string }) {
  return (
    <SafeViewTransition exit="ec-vt-skeleton" default="none">
      <PageSkeletonShell label={label} className="max-w-3xl mx-auto space-y-8">
        <AdminBackHeaderSkeleton titleWidth="w-56" />

        <div className="rounded-[var(--radius)] border border-umber/40 bg-surface p-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-6 w-24 rounded-full" />
          </div>
          <Skeleton className="h-9 w-44" />
        </div>

        <div className="rounded-[var(--radius)] border border-umber/40 bg-surface p-4 md:p-8 space-y-6">
          <Skeleton className="h-6 w-36" />
          <AdminFormFieldsSkeleton rows={3} />
        </div>
      </PageSkeletonShell>
    </SafeViewTransition>
  );
}

/** Matches `/admin/packaging/[id]` (`max-w-3xl mx-auto`: PackagingForm card + Overrides card). */
export function AdminPackagingEditSkeleton({ label = 'Carregando embalagem' }: { label?: string }) {
  return (
    <SafeViewTransition exit="ec-vt-skeleton" default="none">
      <PageSkeletonShell label={label} className="max-w-3xl mx-auto space-y-8">
        <AdminBackHeaderSkeleton titleWidth="w-56" />

        <div className="rounded-[var(--radius)] border border-umber/40 bg-surface p-4 md:p-8 space-y-6">
          <Skeleton className="h-6 w-44" />
          <AdminFormFieldsSkeleton rows={3} />
        </div>

        <div className="rounded-[var(--radius)] border border-umber/40 bg-surface p-4 md:p-8 space-y-4">
          <Skeleton className="h-6 w-48" />
          <SkeletonText lines={2} className="max-w-lg" />
          <div className="space-y-3 pt-2">
            {[0, 1].map((idx) => (
              <Skeleton key={idx} className="h-12 w-full" />
            ))}
          </div>
        </div>
      </PageSkeletonShell>
    </SafeViewTransition>
  );
}

/** Matches `/admin/config` (full-width header + sectioned StoreConfigForm card). */
export function AdminStoreConfigSkeleton({ label = 'Carregando configurações' }: { label?: string }) {
  return (
    <SafeViewTransition exit="ec-vt-skeleton" default="none">
      <PageSkeletonShell label={label} className="space-y-6">
        <Skeleton className="h-9 w-48" />
        <div className="rounded-[var(--radius)] border border-umber/40 bg-surface p-4 md:p-8 space-y-8">
          {[0, 1, 2].map((sectionIdx) => (
            <div key={sectionIdx} className="space-y-4">
              <Skeleton className="h-6 w-44" />
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {[0, 1, 2, 3].map((fieldIdx) => (
                  <div key={fieldIdx} className="space-y-2">
                    <Skeleton className="h-4 w-28" />
                    <Skeleton className="h-10 w-full" />
                  </div>
                ))}
              </div>
            </div>
          ))}
          <div className="flex justify-end pt-2">
            <Skeleton className="h-10 w-40" />
          </div>
        </div>
      </PageSkeletonShell>
    </SafeViewTransition>
  );
}

/** Matches `/admin/lancamento` (header + status hero card + 5 readiness checklist cards). */
export function AdminLaunchSkeleton({ label = 'Carregando checklist de lançamento' }: { label?: string }) {
  return (
    <SafeViewTransition exit="ec-vt-skeleton" default="none">
      <PageSkeletonShell label={label} className="space-y-6">
        <Skeleton className="h-9 w-56" />

        {/* Status Hero Card */}
        <div className="rounded-[var(--radius)] border border-umber/40 bg-surface p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-3 flex-1 max-w-xl">
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="h-7 w-64" />
            <SkeletonText lines={2} />
          </div>
          <Skeleton className="h-10 w-48 shrink-0" />
        </div>

        {/* Checklist Section */}
        <div className="space-y-4">
          <div className="space-y-2">
            <Skeleton className="h-7 w-52" />
            <Skeleton className="h-4 w-96 max-w-full" />
          </div>
          <div className="space-y-3">
            {[0, 1, 2, 3, 4].map((idx) => (
              <div
                key={idx}
                className="rounded-[var(--radius)] border border-umber/40 bg-surface p-4 flex items-start md:items-center justify-between gap-4"
              >
                <div className="flex items-start gap-3 flex-1">
                  <Skeleton className="h-5 w-5 rounded-full shrink-0 mt-0.5" />
                  <div className="space-y-2 flex-1 max-w-2xl">
                    <div className="flex items-center gap-2">
                      <Skeleton className="h-4 w-48" />
                      <Skeleton className="h-5 w-16" />
                    </div>
                    <Skeleton className="h-3.5 w-full max-w-lg" />
                  </div>
                </div>
                <Skeleton className="h-4 w-24 shrink-0" />
              </div>
            ))}
          </div>
        </div>
      </PageSkeletonShell>
    </SafeViewTransition>
  );
}
