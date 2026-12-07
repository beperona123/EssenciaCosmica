import { SafeViewTransition } from '@/reusable/motion/SafeViewTransition';
import { PageSkeletonShell, Skeleton, SkeletonText } from '@/reusable/skeleton/Skeleton';

export default function CartLoading() {
  return (
    <SafeViewTransition exit="ec-vt-skeleton" default="none">
      <main className="min-h-screen relative">
        <PageSkeletonShell
          label="Carregando carrinho"
          className="w-full pt-[20vh] pb-12 flex flex-col items-center gap-8"
        >
          <Skeleton className="h-10 w-56" />
          <div className="w-full px-page-margin border-t border-outline py-12 grid grid-cols-1 lg:grid-cols-3 gap-8">
            <div className="lg:col-span-2 flex flex-col gap-6">
              {[0, 1].map((idx) => (
                <div key={idx} className="flex gap-4 items-center p-4 rounded-lg border border-outline/30">
                  <Skeleton className="w-24 h-24 shrink-0 rounded-md" />
                  <div className="flex-1 flex flex-col gap-2">
                    <Skeleton className="h-5 w-48" />
                    <SkeletonText lines={2} className="max-w-xs" />
                  </div>
                </div>
              ))}
            </div>
            <div className="lg:col-span-1 p-6 rounded-xl border border-outline/30 flex flex-col gap-4">
              <Skeleton className="h-6 w-40" />
              <SkeletonText lines={3} />
              <Skeleton className="h-12 w-full mt-2" />
            </div>
          </div>
        </PageSkeletonShell>
      </main>
    </SafeViewTransition>
  );
}
