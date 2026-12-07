import { SafeViewTransition } from '@/reusable/motion/SafeViewTransition';
import { PageSkeletonShell, Skeleton, SkeletonText } from './Skeleton';

export function AdminListSkeleton({ label = 'Carregando listagem' }: { label?: string }) {
  return (
    <SafeViewTransition exit="ec-vt-skeleton" default="none">
      <PageSkeletonShell label={label} className="w-full flex flex-col gap-6 p-6">
        <div className="flex items-center justify-between gap-4">
          <Skeleton className="h-8 w-52" />
          <Skeleton className="h-10 w-36" />
        </div>
        <div className="rounded-xl border border-outline/30 p-4 flex flex-col gap-3">
          {[0, 1, 2, 3, 4].map((idx) => (
            <div key={idx} className="flex items-center justify-between gap-4 py-2 border-b border-outline/15 last:border-b-0">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-4 w-20" />
            </div>
          ))}
        </div>
      </PageSkeletonShell>
    </SafeViewTransition>
  );
}

export function AdminDetailSkeleton({ label = 'Carregando detalhes' }: { label?: string }) {
  return (
    <SafeViewTransition exit="ec-vt-skeleton" default="none">
      <PageSkeletonShell label={label} className="w-full flex flex-col gap-6 p-6">
        <div className="flex items-center gap-3">
          <Skeleton className="h-8 w-8 rounded-md" />
          <Skeleton className="h-8 w-64" />
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 rounded-xl border border-outline/30 p-6 flex flex-col gap-4">
            <Skeleton className="h-6 w-44" />
            <SkeletonText lines={4} />
          </div>
          <div className="rounded-xl border border-outline/30 p-6 flex flex-col gap-4">
            <Skeleton className="h-6 w-36" />
            <SkeletonText lines={3} />
          </div>
        </div>
      </PageSkeletonShell>
    </SafeViewTransition>
  );
}
