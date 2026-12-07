import { SafeViewTransition } from '@/reusable/motion/SafeViewTransition';
import { PageSkeletonShell, Skeleton, SkeletonText } from '@/reusable/skeleton/Skeleton';

export default function OrderDetailLoading() {
  return (
    <SafeViewTransition exit="ec-vt-skeleton" default="none">
      <PageSkeletonShell label="Carregando pedido" className="w-full flex flex-col gap-6">
        <div className="flex items-center gap-3">
          <Skeleton className="h-8 w-8 rounded-full" />
          <Skeleton className="h-7 w-48" />
        </div>
        <div className="p-5 rounded-lg border border-outline/30 flex flex-col gap-4">
          <Skeleton className="h-6 w-56" />
          <SkeletonText lines={3} />
        </div>
        <div className="p-5 rounded-lg border border-outline/30 flex flex-col gap-4">
          <Skeleton className="h-6 w-40" />
          <SkeletonText lines={4} />
        </div>
      </PageSkeletonShell>
    </SafeViewTransition>
  );
}
