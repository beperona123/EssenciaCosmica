import { FcGoogle } from 'react-icons/fc';
import { Button } from '@/reusable/ui/button';
import { Typography } from '@/reusable/ui/typography';
import { withReturnTo } from '../lib/loginReturnTo';

/**
 * The single Google action on `/login` and `/cadastro`: it signs in, or creates
 * the account on first use (`google-sign-in-feedback` D1). The note under it is
 * the "before" half of telling the visitor an account may be created; Google's
 * own screen can't say it.
 */
export function GoogleSignInButton({ returnTo = '/' }: { returnTo?: string }) {
  // The page that asked for the login rides along the OAuth round trip
  // (auth "Login returns to the page that required it").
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
