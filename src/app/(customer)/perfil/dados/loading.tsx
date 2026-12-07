import { SafeViewTransition } from '@/reusable/motion/SafeViewTransition';
import { PageSkeletonShell, Skeleton } from '@/reusable/skeleton/Skeleton';

export default function ProfileDataLoading() {
  return (
    <SafeViewTransition exit="ec-vt-skeleton" default="none">
      <PageSkeletonShell label="Carregando dados pessoais" className="w-full flex flex-col gap-5">
        <Skeleton className="h-7 w-48" />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[0, 1, 2, 3].map((idx) => (
            <div key={idx} className="flex flex-col gap-2">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-11 w-full" />
            </div>
          ))}
        </div>
      </PageSkeletonShell>
    </SafeViewTransition>
  );
}
