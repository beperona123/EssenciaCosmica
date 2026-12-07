import { SafeViewTransition } from '@/reusable/motion/SafeViewTransition';
import { PageSkeletonShell, Skeleton, SkeletonText } from '@/reusable/skeleton/Skeleton';

export default function ProductDetailLoading() {
  return (
    <SafeViewTransition exit="ec-vt-skeleton" default="none">
      <main className="min-h-screen flex flex-col">
        <PageSkeletonShell
          label="Carregando detalhes do produto"
          className="flex-1 flex flex-col pb-[10vh] pt-[23vh] px-page-margin gap-8"
        >
          <div className="flex flex-col lg:flex-row gap-8 items-stretch">
            <div className="hidden lg:grid lg:w-[60%] grid-cols-2 grid-rows-3 gap-4 min-h-[600px]">
              {[0, 1, 2, 3, 4, 5].map((idx) => (
                <Skeleton key={idx} className="w-full h-full rounded-xl" />
              ))}
            </div>
            <div className="w-full lg:w-[40%] flex flex-col gap-5 p-6 lg:p-10 rounded-xl border border-outline/30">
              <Skeleton className="h-4 w-36" />
              <Skeleton className="h-10 w-64" />
              <Skeleton className="w-full aspect-[4/5] rounded-xl lg:hidden" />
              <SkeletonText lines={3} />
              <Skeleton className="h-9 w-40 mt-2" />
              <Skeleton className="h-12 w-full mt-2" />
              <Skeleton className="h-12 w-full" />
            </div>
          </div>
        </PageSkeletonShell>
      </main>
    </SafeViewTransition>
  );
}
