import React from 'react';
import { SafeViewTransition } from '@/reusable/motion/SafeViewTransition';
import { PageSkeletonShell, Skeleton, SkeletonText } from './Skeleton';

/**
 * Product cards list skeleton used both inside `ProductsPageSkeleton` and
 * when `ProductsPage` receives `isLoading={true}`.
 */
export function ProductsCardsSkeleton() {
  return (
    <div className="flex flex-col justify-center gap-16 w-full" aria-hidden="true">
      {[0, 1].map((idx) => (
        <div
          key={idx}
          className="flex flex-col lg:flex-row gap-6 lg:gap-16 items-start justify-start w-full"
        >
          <Skeleton className="w-full lg:w-[55%] shrink-0 aspect-[16/9]" />
          <div className="flex flex-col min-[550px]:max-lg:flex-row min-[550px]:max-lg:items-end lg:flex-col h-full justify-end gap-3 w-full lg:w-[38%]">
            <div className="flex flex-col gap-2 min-[550px]:max-lg:w-[65%] lg:w-full">
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="h-9 md:h-10 2xl:h-14 w-56" />
              <Skeleton className="h-4 w-44" />
              <Skeleton className="h-7 w-40 mt-1" />
            </div>
            <div className="flex flex-col gap-3 w-full mt-2">
              <Skeleton className="h-8 w-36" />
              <Skeleton className="h-12 w-full" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

/** Matches `/produtos` (`ProductsPage` + `ProductsSidebar` + `ProductCard`). */
export function ProductsPageSkeleton() {
  return (
    <SafeViewTransition exit="ec-vt-skeleton" default="none">
      <main className="min-h-screen flex flex-col">
        <PageSkeletonShell label="Carregando produtos" className="flex-1 flex flex-col w-full">
          {/* Top Header Section */}
          <div className="w-full pt-[20vh] pb-12 flex flex-col items-center justify-center gap-8 px-6">
            <Skeleton className="h-10 md:h-12 w-48" />
            <Skeleton className="h-11 w-full max-w-md rounded-full" />
          </div>

          <div className="flex-1 flex flex-col md:flex-row border-t border-outline/10">
            {/* Desktop Sidebar */}
            <aside className="hidden lg:flex lg:w-[200px] 2xl:w-[350px] shrink-0 flex-col gap-4 px-4 2xl:px-8 py-12 border-r border-outline/10">
              <div className="flex items-center justify-between px-2 py-2">
                <Skeleton className="h-6 w-28" />
                <Skeleton className="h-5 w-5" />
              </div>
              <div className="flex flex-col gap-2">
                {[0, 1, 2, 3].map((idx) => (
                  <div key={idx} className="flex items-center gap-3 px-2 py-2">
                    <Skeleton className="w-6 h-6 shrink-0" />
                    <Skeleton className="h-4 w-28" />
                  </div>
                ))}
              </div>
            </aside>

            {/* Main Product Cards */}
            <div className="flex-1 px-6 md:px-12 py-12 flex flex-col gap-10">
              <ProductsCardsSkeleton />
            </div>
          </div>
        </PageSkeletonShell>
      </main>
    </SafeViewTransition>
  );
}

/** Matches `/produtos/[slug]` (`ProductDetailPage`: 60/40 gallery + RoughCard + desktop bottom 3-col card). */
export function ProductDetailSkeleton() {
  return (
    <SafeViewTransition exit="ec-vt-skeleton" default="none">
      <main className="min-h-screen flex flex-col">
        <PageSkeletonShell
          label="Carregando detalhes do produto"
          className="flex-1 flex flex-col pb-[10vh] pt-[23vh] px-page-margin gap-8"
        >
          {/* Top Section: Gallery (60%) + Main Info Card (40%) */}
          <div className="flex flex-col lg:flex-row gap-8 items-stretch">
            {/* Desktop Left 2x3 Gallery */}
            <div className="hidden lg:block w-full lg:w-[60%]">
              <div className="grid grid-cols-2 grid-rows-3 gap-4 h-full min-h-[780px]">
                {[0, 1, 2, 3, 4, 5].map((idx) => (
                  <Skeleton key={idx} className="w-full h-full min-h-[240px]" />
                ))}
              </div>
            </div>

            {/* Right Info Card */}
            <div className="w-full lg:w-[40%] flex flex-col">
              <div className="p-6 lg:p-10 flex flex-col h-full rounded-[var(--radius)] border border-outline/30 gap-4">
                <div className="flex flex-col gap-2">
                  <Skeleton className="h-3.5 w-24" />
                  <Skeleton className="h-10 2xl:h-14 w-64" />
                  <Skeleton className="h-4 w-48" />
                  <Skeleton className="h-7 w-40 mt-1" />
                </div>

                {/* Mobile Carousel */}
                <Skeleton className="w-full aspect-[4/5] mt-2 lg:hidden" />

                {/* Description */}
                <SkeletonText lines={3} className="mt-2" />

                {/* Price */}
                <Skeleton className="h-9 w-40 mt-2" />

                {/* Action Buttons (side-by-side on xl+) */}
                <div className="flex flex-col xl:flex-row gap-4 mt-2">
                  <Skeleton className="h-12 flex-1" />
                  <Skeleton className="h-12 flex-1" />
                </div>

                {/* Divider + Aroma Notes */}
                <div className="border-t border-outline/20 my-4" />
                <div className="flex flex-col gap-4">
                  <Skeleton className="h-6 w-36" />
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-12 gap-y-5">
                    {[0, 1].map((idx) => (
                      <div key={idx} className="flex flex-col gap-2">
                        <Skeleton className="h-5 w-28" />
                        <SkeletonText lines={2} />
                      </div>
                    ))}
                  </div>
                </div>

                {/* Divider + Ritual */}
                <div className="border-t border-outline/20 my-4" />
                <div className="flex flex-col gap-3">
                  <Skeleton className="h-6 w-24" />
                  <SkeletonText lines={3} />
                </div>
              </div>
            </div>
          </div>

          {/* Desktop Bottom 3-Column Info Card */}
          <div className="hidden lg:block w-full">
            <div className="rounded-[var(--radius)] border border-outline/30 p-10">
              <div className="grid grid-cols-3 gap-12">
                {[0, 1, 2].map((idx) => (
                  <div key={idx} className="flex flex-col gap-4">
                    <Skeleton className="h-6 w-32" />
                    <SkeletonText lines={4} />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </PageSkeletonShell>
      </main>
    </SafeViewTransition>
  );
}

/** Matches `/carrinho` (`CartPage` + `CartItemList` + delivery/shipping + sticky `OrderSummary`). */
export function CartPageSkeleton() {
  return (
    <SafeViewTransition exit="ec-vt-skeleton" default="none">
      <main className="min-h-screen relative">
        <PageSkeletonShell
          label="Carregando carrinho"
          className="w-full pt-[20vh] pb-3 lg:pb-12 flex flex-col items-center justify-center gap-8"
        >
          <Skeleton className="h-10 w-56" />
          <div className="w-full px-page-margin border-t border-outline py-12 grid grid-cols-1 lg:grid-cols-3 gap-8">
            {/* Left column: Items table + Delivery/Shipping */}
            <div className="lg:col-span-2 flex flex-col gap-8">
              <div className="flex flex-col rounded-[var(--radius)] border border-outline p-4 lg:p-6 gap-4">
                <Skeleton className="h-7 w-20" />
                <div className="grid grid-cols-3 md:grid-cols-4 gap-4 pb-2 border-b border-outline/30">
                  <Skeleton className="h-4 w-20" />
                  <Skeleton className="h-4 w-20 hidden md:block" />
                  <Skeleton className="h-4 w-12 mx-auto" />
                  <Skeleton className="h-4 w-16 ml-auto" />
                </div>
                {[0, 1].map((idx) => (
                  <div
                    key={idx}
                    className="flex items-end justify-between gap-4 py-4 border-b border-outline/30 last:border-b-0"
                  >
                    <div className="flex items-end gap-3 lg:gap-4 flex-1 min-w-0">
                      <Skeleton className="w-16 h-16 lg:w-44 lg:h-44 shrink-0" />
                      <div className="flex flex-col gap-2 flex-1 max-w-xs">
                        <Skeleton className="h-3 w-20" />
                        <Skeleton className="h-6 lg:h-8 w-44" />
                      </div>
                    </div>
                    <Skeleton className="h-5 w-20 hidden md:block" />
                    <Skeleton className="h-9 w-20 lg:w-24" />
                    <Skeleton className="h-5 w-20" />
                  </div>
                ))}
              </div>

              {/* Delivery & Shipping section */}
              <div className="flex flex-col gap-4">
                <Skeleton className="h-7 w-56" />
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="p-5 rounded-[var(--radius)] border border-outline/30 flex flex-col gap-3">
                    <Skeleton className="h-5 w-36" />
                    <SkeletonText lines={2} />
                  </div>
                  <div className="p-5 rounded-[var(--radius)] border border-outline/30 flex flex-col gap-3">
                    <Skeleton className="h-5 w-32" />
                    <SkeletonText lines={2} />
                  </div>
                </div>
              </div>
            </div>

            {/* Right column: OrderSummary */}
            <div className="lg:col-span-1 self-start border border-outline rounded-[var(--radius)] p-4 lg:p-6 flex flex-col gap-6">
              <Skeleton className="h-7 w-44" />
              <div className="flex gap-2">
                <Skeleton className="h-10 flex-1" />
                <Skeleton className="h-10 w-24 lg:w-32" />
              </div>
              <div className="flex flex-col gap-3 border-t border-outline pt-4">
                <div className="flex justify-between">
                  <Skeleton className="h-4 w-20" />
                  <Skeleton className="h-4 w-24" />
                </div>
                <div className="flex justify-between">
                  <Skeleton className="h-4 w-16" />
                  <Skeleton className="h-4 w-20" />
                </div>
              </div>
              <div className="border-t border-outline pt-4 flex justify-between items-center">
                <Skeleton className="h-5 w-16" />
                <Skeleton className="h-7 w-28" />
              </div>
              <div className="flex flex-col gap-2">
                <Skeleton className="h-4 w-48 mx-auto" />
                <Skeleton className="h-12 w-full" />
              </div>
            </div>
          </div>
        </PageSkeletonShell>
      </main>
    </SafeViewTransition>
  );
}

/** Matches `/perfil/layout.tsx` (`ProfileShell` + `ProfileSidebar`). */
export function ProfileShellSkeleton() {
  return (
    <main className="flex flex-col min-h-screen">
      <PageSkeletonShell label="Carregando perfil" className="flex-1 flex flex-col w-full">
        <div className="w-full pt-[20vh] pb-3 lg:pb-12 flex flex-col items-center justify-center gap-8 px-6">
          <Skeleton className="h-10 w-48" />
        </div>
        <div className="flex flex-col lg:flex-row lg:border-t border-outline/10">
          <aside className="lg:w-[200px] 2xl:w-[350px] shrink-0 flex flex-col gap-4 px-4 2xl:px-8 pb-4 lg:py-12 border-b md:border-b-0 lg:border-r lg:border-outline/10">
            <Skeleton className="h-7 w-32 mx-auto lg:mx-0" />
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:flex lg:flex-col gap-2">
              {[0, 1, 2, 3].map((idx) => (
                <Skeleton key={idx} className="h-11 w-full" />
              ))}
            </div>
            <div className="hidden lg:block mt-auto pt-6 border-t border-outline/10">
              <Skeleton className="h-11 w-full" />
            </div>
          </aside>
          <div className="w-full px-6 lg:px-12 py-12 flex flex-col gap-6">
            <Skeleton className="h-8 w-44" />
            <SkeletonText lines={4} className="max-w-2xl" />
          </div>
        </div>
      </PageSkeletonShell>
    </main>
  );
}

/** Matches `/perfil/dados` (`PersonalInfoSection`: header + 2-col name row + 3 full-width rows). */
export function ProfileDataSkeleton() {
  return (
    <SafeViewTransition exit="ec-vt-skeleton" default="none">
      <PageSkeletonShell label="Carregando dados pessoais" className="w-full flex flex-col gap-6 lg:max-w-6xl">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex flex-col gap-2">
            <Skeleton className="h-8 w-44" />
            <Skeleton className="h-4 w-64" />
          </div>
          <Skeleton className="h-10 w-44" />
        </div>

        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {[0, 1].map((idx) => (
              <div key={idx} className="flex flex-col gap-2">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-11 w-full" />
              </div>
            ))}
          </div>
          {[0, 1, 2].map((idx) => (
            <div key={idx} className="flex flex-col gap-2">
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-11 w-full" />
            </div>
          ))}
        </div>
      </PageSkeletonShell>
    </SafeViewTransition>
  );
}

/** Matches `/perfil/enderecos` (`AddressesSection`: title + 2-column grid of min-h-[200px] cards). */
export function ProfileAddressesSkeleton() {
  return (
    <SafeViewTransition exit="ec-vt-skeleton" default="none">
      <PageSkeletonShell label="Carregando endereços" className="w-full flex flex-col">
        <Skeleton className="h-8 w-36 mb-2" />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mt-4">
          {[0, 1].map((idx) => (
            <div
              key={idx}
              className="p-6 rounded-[var(--radius)] border border-outline/30 flex flex-col justify-between gap-4 min-h-[200px]"
            >
              <div className="flex flex-col gap-3">
                <Skeleton className="h-5 w-36" />
                <SkeletonText lines={3} />
              </div>
              <div className="flex gap-3 pt-2">
                <Skeleton className="h-9 w-24" />
                <Skeleton className="h-9 w-24" />
              </div>
            </div>
          ))}
        </div>
      </PageSkeletonShell>
    </SafeViewTransition>
  );
}

/** Matches `/perfil/pedidos` (`OrdersSection`: heading + 3-column order cards). */
export function ProfileOrdersSkeleton({ label = 'Carregando pedidos...' }: { label?: string }) {
  return (
    <SafeViewTransition exit="ec-vt-skeleton" default="none">
      <PageSkeletonShell label={label} className="w-full flex flex-col gap-6">
        <Skeleton className="h-8 w-40 mb-2" />
        <div className="flex flex-col gap-4">
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              className="flex flex-col md:flex-row px-6 py-10 gap-4 bg-surface border border-outline/30 rounded-[var(--radius)] items-center justify-between"
            >
              {/* Left Column: ID and Status */}
              <div className="flex flex-col gap-2 w-full md:w-1/4">
                <Skeleton className="h-6 w-36" />
                <Skeleton className="h-4 w-28" />
              </div>

              {/* Center Column: Products */}
              <div className="flex flex-col w-full md:w-2/4 gap-3 border-y md:border-y-0 md:border-x border-outline/10 py-4 md:py-0 md:px-4">
                {[0, 1].map((itemIdx) => (
                  <div key={itemIdx} className="flex justify-between items-center gap-4">
                    <div className="flex flex-col gap-1.5 flex-1">
                      <Skeleton className="h-3 w-20" />
                      <Skeleton className="h-4 w-44" />
                    </div>
                    <Skeleton className="h-4 w-8" />
                  </div>
                ))}
              </div>

              {/* Right Column: Totals and Actions */}
              <div className="flex flex-col w-full md:w-1/4 md:items-end gap-3">
                <div className="flex flex-col md:items-end gap-1.5">
                  <Skeleton className="h-3.5 w-36" />
                  <Skeleton className="h-8 w-28" />
                </div>
                <div className="flex flex-col md:flex-row gap-2 w-full md:w-auto">
                  <Skeleton className="h-10 w-full md:w-36" />
                  <Skeleton className="h-10 w-full md:w-24" />
                </div>
              </div>
            </div>
          ))}
        </div>
      </PageSkeletonShell>
    </SafeViewTransition>
  );
}

/** Matches `/perfil/pedidos/[id]` (`OrderDetailsSection`: back header, payment banner, timeline, items, address + summary). */
export function ProfileOrderDetailSkeleton({ label = 'Carregando pedido...' }: { label?: string }) {
  return (
    <SafeViewTransition exit="ec-vt-skeleton" default="none">
      <PageSkeletonShell label={label} className="w-full flex flex-col gap-8">
        {/* Back button + Order header */}
        <div className="flex items-center gap-4">
          <Skeleton className="h-10 w-10 rounded-full shrink-0" />
          <div className="flex flex-col gap-1.5">
            <Skeleton className="h-3.5 w-40" />
            <Skeleton className="h-8 w-52" />
            <Skeleton className="h-4 w-32" />
          </div>
        </div>

        {/* Payment outcome / Pix panel */}
        <div className="w-full flex flex-col sm:flex-row items-start sm:items-center gap-4 border border-outline/30 rounded-[var(--radius)] px-5 py-4">
          <Skeleton className="h-9 w-9 rounded-full shrink-0" />
          <div className="flex flex-col gap-2 flex-1 w-full">
            <Skeleton className="h-6 w-48" />
            <Skeleton className="h-4 w-72 max-w-full" />
          </div>
        </div>

        {/* Order Timeline */}
        <div className="border border-outline/20 rounded-[var(--radius)] p-5 flex items-center justify-between gap-4">
          {[0, 1, 2, 3].map((idx) => (
            <div key={idx} className="flex flex-col items-center gap-2 flex-1">
              <Skeleton className="h-7 w-7 rounded-full" />
              <Skeleton className="h-3.5 w-16" />
            </div>
          ))}
        </div>

        {/* Items card */}
        <div className="border border-outline/30 rounded-[var(--radius)] p-6 flex flex-col gap-4 bg-surface">
          <Skeleton className="h-6 w-20" />
          {[0, 1].map((idx) => (
            <div
              key={idx}
              className="flex flex-col md:flex-row md:items-end justify-between gap-4 py-4 border-b border-outline/20 last:border-b-0"
            >
              <div className="flex gap-4 items-center flex-1">
                <Skeleton className="w-20 h-20 md:w-24 md:h-24 lg:w-32 lg:h-32 shrink-0" />
                <div className="flex flex-col gap-2">
                  <Skeleton className="h-3.5 w-20" />
                  <Skeleton className="h-5 w-44" />
                </div>
              </div>
              <div className="flex items-center justify-between md:gap-10">
                <Skeleton className="h-4 w-20" />
                <Skeleton className="h-4 w-8" />
                <Skeleton className="h-5 w-24" />
              </div>
            </div>
          ))}
        </div>

        {/* Bottom 2-column Address + Summary */}
        <div className="flex flex-col md:flex-row gap-6">
          <div className="flex-1 flex flex-col border border-outline/30 rounded-[var(--radius)] p-6 gap-4 bg-surface">
            <Skeleton className="h-6 w-44" />
            <SkeletonText lines={3} />
          </div>
          <div className="flex-1 flex flex-col border border-outline/30 rounded-[var(--radius)] p-6 gap-4">
            <Skeleton className="h-6 w-40" />
            <div className="flex flex-col gap-2.5">
              {[0, 1].map((idx) => (
                <div key={idx} className="flex justify-between">
                  <Skeleton className="h-4 w-20" />
                  <Skeleton className="h-4 w-24" />
                </div>
              ))}
              <div className="pt-3 mt-1 border-t border-outline/20 flex justify-between">
                <Skeleton className="h-5 w-16" />
                <Skeleton className="h-5 w-28" />
              </div>
            </div>
          </div>
        </div>
      </PageSkeletonShell>
    </SafeViewTransition>
  );
}
