import { PublicHeader } from '@/reusable/layout/PublicHeader';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { TransitionLink as Link } from '@/reusable/ui/TransitionLink';

/** Not-found state for `/produtos/[slug]` with an unknown reference. */
export function ProductNotFound() {
  return (
    <main className="min-h-screen flex flex-col">
      <PublicHeader animateIntro={false} />
      <div className="flex-1 flex flex-col items-center justify-center gap-6 px-page-margin text-center pt-[23vh] pb-[10vh]">
        <Typography variant="h1" color="light-bg">Produto não encontrado</Typography>
        <Typography variant="body" color="light-bg" className="opacity-70 max-w-md">
          O produto que você procura não existe ou saiu do catálogo.
        </Typography>
        <Link href="/produtos"><Button size="lg">Ver todos os produtos</Button></Link>
      </div>
    </main>
  );
}
