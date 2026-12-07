import { SafeViewTransition } from '@/reusable/motion/SafeViewTransition';
import { PageSkeletonShell, Skeleton, SkeletonText } from '@/reusable/skeleton/Skeleton';

export default function ProfileAddressesLoading() {
  return (
    <SafeViewTransition exit="ec-vt-skeleton" default="none">
      <PageSkeletonShell label="Carregando endereços" className="w-full flex flex-col gap-5">
        <Skeleton className="h-7 w-44" />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[0, 1].map((idx) => (
            <div key={idx} className="p-5 rounded-xl border border-outline/30 flex flex-col gap-3 min-h-[160px]">
              <Skeleton className="h-5 w-36" />
              <SkeletonText lines={3} />
            </div>
          ))}
        </div>
      </PageSkeletonShell>
    </SafeViewTransition>
  );
}
