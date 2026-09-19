'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import axios from 'axios';
import { apiErrorMessage, hasErrorResponse } from '@/lib/http-error';
import { Typography } from '@/reusable/ui/typography';
import { Input } from '@/reusable/ui/input';
import { Button } from '@/reusable/ui/button';
import { RoughCard } from '@/reusable/ui/RoughCard';
import { appToast } from '@/lib/toast';

export default function AdminLogin() {
  const router = useRouter();
  const [step, setStep] = useState<1 | 2>(1);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const handleRequestOTP = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setErrorMessage('');
    try {
      await axios.post('/api/admin/auth/request-otp', { email, password });
      appToast.success('Código MFA enviado para o seu e-mail');
      setStep(2);
    } catch (err: unknown) {
      const msg = hasErrorResponse(err)
        ? apiErrorMessage(err, 'Credenciais inválidas ou acesso negado.')
        : 'Ocorreu um erro ao processar o login.';
      setErrorMessage(msg);
      appToast.error(msg);
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyOTP = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setErrorMessage('');
    try {
      await axios.post('/api/admin/auth/verify-otp', { email, password, code });
      appToast.success('Autenticação concluída');
      router.push('/admin');
      router.refresh();
    } catch (err: unknown) {
      const msg = hasErrorResponse(err)
        ? apiErrorMessage(err, 'Código inválido ou expirado.')
        : 'Ocorreu um erro ao verificar o código.';
      setErrorMessage(msg);
      appToast.error(msg);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-surface p-4">
      <RoughCard
        className="w-full max-w-md p-8"
        backgroundContent={
          <>
            {/* Texture Background */}
            <div
              className="absolute inset-0 z-0 pointer-events-none"
              style={{
                backgroundImage: "url('/images/Cloth_Tile_Texture.png')",
                backgroundRepeat: "repeat",
                backgroundSize: "600px"
              }}
            />
            {/* Color Overlay with Mix Blend */}
            <div className="absolute inset-0 z-0 pointer-events-none bg-secondary-container/80 mix-blend-multiply" />
          </>
        }
      >
        <div className="text-center mb-8">
          <Typography variant="h1" color="light-bg" className="mb-2">Admin Login</Typography>
          <Typography variant="body" color="light-bg" className="opacity-70">
            Acesso restrito ao painel administrativo.
          </Typography>
        </div>

        {/* Accessible live error region */}
        {errorMessage && (
          <div
            role="alert"
            aria-live="assertive"
            className="mb-4 rounded-md bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700"
          >
            {errorMessage}
          </div>
        )}

        {step === 1 ? (
          <form onSubmit={handleRequestOTP} className="space-y-4">
            <div>
              <Typography asChild variant="body" color="light-bg" className="block text-sm font-medium mb-1">
                <label htmlFor="admin-email">E-mail</label>
              </Typography>
              <Input
                id="admin-email"
                variant="onLightBG"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@essenciacosmica.com"
                aria-required="true"
              />
            </div>
            <div>
              <Typography asChild variant="body" color="light-bg" className="block text-sm font-medium mb-1">
                <label htmlFor="admin-password">Senha</label>
              </Typography>
              <Input
                id="admin-password"
                variant="onLightBG"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Sua senha"
                aria-required="true"
              />
            </div>
            <Button
              id="admin-login-submit"
              type="submit"
              className="w-full mt-4"
              disabled={isLoading}
              isLoading={isLoading}
            >
              Continuar
            </Button>
          </form>
        ) : (
          <form onSubmit={handleVerifyOTP} className="space-y-4">
            <div>
              <Typography asChild variant="body" color="light-bg" className="block text-sm font-medium mb-1">
                <label htmlFor="admin-mfa-code">Código MFA (E-mail)</label>
              </Typography>
              <Input
                id="admin-mfa-code"
                variant="onLightBG"
                type="text"
                required
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="000000"
                className="text-center tracking-widest text-lg"
                aria-required="true"
                inputMode="numeric"
                pattern="[0-9]*"
              />
            </div>
            <Button
              id="admin-mfa-submit"
              type="submit"
              className="w-full mt-4"
              disabled={isLoading}
              isLoading={isLoading}
            >
              Acessar
            </Button>
            <Typography
              asChild
              variant="body"
              color="light-bg"
              className="text-xs w-full text-center mt-2 opacity-70 hover:opacity-100 cursor-pointer"
            >
              <button type="button" onClick={() => { setStep(1); setErrorMessage(''); }}>
                Voltar
              </button>
            </Typography>
          </form>
        )}
      </RoughCard>
    </div>
  );
}
