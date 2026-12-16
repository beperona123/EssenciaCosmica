import { FcGoogle } from 'react-icons/fc';
import { Button } from '@/reusable/ui/button';
import { Typography } from '@/reusable/ui/typography';
import { withReturnTo } from '@/lib/auth/returnTo';

// Ação única para entrar ou criar conta via Google; a nota abaixo avisa sobre criação automática antes do redirecionamento
export function GoogleSignInButton({ returnTo = '/' }: { returnTo?: string }) {
  // Propaga returnTo através do fluxo OAuth para retornar à página de origem
  const href = withReturnTo('/api/auth/google', returnTo);
  return (
    <div className="flex flex-col items-center gap-2 w-full">
      <Button asChild variant="integration" size="integration">
        <a href={href}>
          Continuar com o Google
          <FcGoogle className="!w-10 !h-10" />
        </a>
      </Button>
      <Typography variant="body" color="dark-bg" className="text-xs lg:text-sm text-center opacity-90">
        Se ainda não tiver conta, ela será criada com seu e-mail do Google.
      </Typography>
    </div>
  );
}
