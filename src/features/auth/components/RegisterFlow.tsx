"use client";

import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowLeft } from 'lucide-react';
import { FcGoogle } from 'react-icons/fc';
import { useAuthLayout } from './AuthLayout';
import { Typography } from '@/reusable/ui/typography';
import { Input } from '@/reusable/ui/input';
import { Button } from '@/reusable/ui/button';
import { PhoneInput } from '@/reusable/ui/form-inputs/PhoneInput';
import { CpfInput } from '@/reusable/ui/form-inputs/CpfInput';
import { CepInput } from '@/reusable/ui/form-inputs/CepInput';
import { PasswordInput } from '@/reusable/ui/form-inputs/PasswordInput';
import { CodeInput } from '@/reusable/ui/form-inputs/CodeInput';
import { PasswordRequirements } from '@/features/auth/components/PasswordRequirements';
import { Checkbox } from '@/reusable/ui/checkbox';
import { FeedbackModal } from '@/reusable/ui/FeedbackModal';
import { useCartStore } from '@/store/useCartStore';
import { useRegisterStore } from '@/store/useRegisterStore';
import { useAsyncGuard } from '@/reusable/hooks/useAsyncGuard';
import { baseRegisterSchema } from '@/schemas/auth.schema';
import axios from 'axios';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/reusable/ui/form';

const steps = [
  { title: 'E-mail' },
  { title: 'Autorização' },
  { title: 'Informações' },
  { title: 'Senha' }
];

type ModalState = {
  isOpen: boolean;
  title: string;
  message: string | React.ReactNode;
  type: 'success' | 'error' | 'info';
  onConfirm?: () => void;
  confirmText?: string;
};

/**
 * Props each step form receives from `RegisterFlow`. The step components live at
 * module scope (not nested in `RegisterFlow`'s body) so a parent re-render — a
 * `setModalState`, say — never remounts the active step, which would drop input
 * focus and reset `CodeForm`'s countdown.
 */
interface StepProps {
  setCurrentStep: React.Dispatch<React.SetStateAction<number>>;
  setModalState: React.Dispatch<React.SetStateAction<ModalState>>;
  closeModal: () => void;
}

// Step 0: E-mail Form
function EmailForm({ setCurrentStep, setModalState, closeModal }: StepProps) {
  const isCheckoutFlow = useCartStore((s) => s.isCheckoutFlow);
  const { email: savedEmail, updateState } = useRegisterStore();
  const form = useForm({
    defaultValues: { email: savedEmail || '' },
    resolver: zodResolver(z.object({ email: z.string().email('E-mail inválido') })),
    mode: 'onSubmit'
  });

  const isLoading = form.formState.isSubmitting;

  const onSubmit = async (data: { email: string }) => {
    // Save input value to Zustand before sending
    updateState({ email: data.email, code: '' });
    try {
      await axios.post('/api/auth/register-otp', { email: data.email });
    } catch (error) {
      setModalState({
        isOpen: true,
        type: 'error',
        title: 'Erro',
        message: (error as { response?: { data?: { error?: string } } })?.response?.data?.error || 'Ocorreu um erro',
        onConfirm: closeModal
      });
      return;
    }

    setModalState({
      isOpen: true,
      type: 'success',
      title: 'Verifique seu e-mail',
      message: 'Um código de confirmação foi enviado para seu e-mail. Confira sua caixa de entrada e digite o código a seguir.',
      onConfirm: () => {
        closeModal();
        setCurrentStep(1);
      }
    });
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6 w-full">
        <div className="flex flex-col items-center justify-center gap-2 mb-4 lg:mb-12">
          <Typography variant="h1" as="h1" color="dark-bg" className="text-center">
            Crie sua conta
          </Typography>
          {isCheckoutFlow && <Typography variant='body' color='dark-bg' className='text-center'>É necessário ter uma conta para finalizar sua compra</Typography>}
        </div>

        <Button
          type="button"
          variant="secondary"
          disabled
          title="Login com o Google em breve"
          className="w-full bg-white/90 flex items-center justify-center gap-3 !py-8 rounded-full tracking-wide"
        >
          Criar com o Google (em breve)
          <FcGoogle className="!w-10 !h-10" />
        </Button>

        <div className="flex items-center w-full gap-4 opacity-50 py-2">
          <div className="flex-1 h-px bg-white" />
          <Typography variant="body" color="dark-bg" className="text-xs uppercase tracking-widest">ou</Typography>
          <div className="flex-1 h-px bg-white" />
        </div>

        <FormField
          control={form.control}
          name="email"
          render={({ field }) => (
            <FormItem>
              <FormLabel>E-mail</FormLabel>
              <FormControl>
                <Input placeholder="Seu e-mail" {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <Button
          type="submit"
          variant="auth"
          size="auth"
          isLoading={isLoading}
        >
          Cadastrar Email
        </Button>
      </form>
    </Form>
  );
}

// Step 1: Code Form
function CodeForm({ setCurrentStep, setModalState, closeModal }: StepProps) {
  const { code: savedCode, email, updateState } = useRegisterStore();
  const [timeLeft, setTimeLeft] = useState(1800); // 30 minutes
  const { pending: isResending, run: runResend } = useAsyncGuard();

  const form = useForm({
    defaultValues: { code: savedCode || '' },
    resolver: zodResolver(z.object({ code: z.string().length(6, 'Código incompleto') })),
    mode: 'onSubmit'
  });

  React.useEffect(() => {
    const interval = setInterval(() => {
      setTimeLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  // Single-fire: a second tap before the request resolves is a no-op, so one
  // activation sends at most one code.
  const handleResend = () =>
    runResend(async () => {
      try {
        updateState({ code: '' });
        form.setValue('code', '');
        await axios.post('/api/auth/register-otp', { email: email || '' });
        setModalState({
          isOpen: true,
          type: 'success',
          title: 'Código gerado',
          message: 'Verifique seu e-mail para o novo código.',
          onConfirm: closeModal
        });
        setTimeLeft(1800);
      } catch (error) {
        const err = error as { response?: { status?: number; data?: { code?: string; error?: string } } };
        const isRateLimit = err.response?.status === 429 || err.response?.data?.code === 'TOO_MANY_REQUESTS';
        setModalState({
          isOpen: true,
          type: 'error',
          title: isRateLimit ? 'Limite Atingido' : 'Erro',
          message: isRateLimit
            ? 'Você atingiu o limite de códigos gerados para o seu e-mail. Tente novamente em 15 minutos.'
            : (err.response?.data?.error || 'Muitas requisições'),
          onConfirm: closeModal
        });
      }
    });

  const code = useWatch({ control: form.control, name: 'code' });
  const isLoading = form.formState.isSubmitting;

  const onSubmit = async (data: { code: string }) => {
    // Save current input to Zustand
    updateState({ code: data.code });
    try {
      const response = await axios.post('/api/auth/verify-otp', { email: email || '', code: data.code });
      updateState({ registerToken: response.data.registerToken });
    } catch (error) {
      const err = error as { response?: { data?: { code?: string; error?: string } } };
      const errCode = err.response?.data?.code;
      setModalState({
        isOpen: true,
        title: errCode === 'OTP_EXPIRED' ? 'Código Expirado' : 'Código Inválido',
        type: 'error',
        message: err.response?.data?.error || 'Erro ao verificar',
        onConfirm: closeModal
      });
      return;
    }

    setModalState({
      isOpen: true,
      type: 'success',
      title: 'Código Confirmado',
      message: 'Prossiga com a criação da sua conta.',
      onConfirm: () => {
        closeModal();
        setCurrentStep(2);
      }
    });
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6 w-full">
        <Typography variant="h1" color="dark-bg" as="h1" className="mb-4 lg:mb-12 text-center">Insira o Código</Typography>
        <div className='w-full flex flex-col gap-2 md:gap-3'>


          <FormField
            control={form.control}
            name="code"
            render={({ field }) => (
              <FormItem>
                <FormControl>
                  <CodeInput
                    {...field}
                    onChange={field.onChange}
                    error={!!form.formState.errors.code}
                    className="text-black"
                  />
                </FormControl>
                <FormMessage className="text-center" />
              </FormItem>
            )}
          />
          <div className="flex flex-col sm:flex-row justify-between items-center w-full mt-2 gap-2">
            <Typography variant="body" color="dark-bg" className="text-sm opacity-80">
              Seu código expira em {formatTime(timeLeft)}
            </Typography>
            <button
              type="button"
              onClick={handleResend}
              disabled={isResending}
              className="disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Typography variant="subtleLink">
                Não recebeu? Gerar novamente
              </Typography>
            </button>
          </div>

        </div>
        <Button
          type="submit"
          variant="auth"
          size="auth"
          className="mt-4"
          isLoading={isLoading}
          disabled={!code || code.length !== 6}
        >
          Confirmar código
        </Button>
      </form>
    </Form>
  );
}

// Step 2: Data Form
function DataForm({ setCurrentStep }: StepProps) {
  const checkoutCep = useCartStore((s) => s.checkoutCep);
  const dataSchema = baseRegisterSchema.pick({
    firstName: true, lastName: true, phone: true, cpf: true,
    cep: true, street: true, number: true, neighborhood: true, complement: true,
    city: true, state: true,
  });

  const store = useRegisterStore();
  const form = useForm({
    defaultValues: {
      firstName: store.firstName || '', lastName: store.lastName || '', phone: store.phone || '', cpf: store.cpf || '',
      cep: store.cep || checkoutCep || '', street: store.street || '', number: store.number || '', neighborhood: store.neighborhood || '', complement: store.complement || '',
      city: store.city || '', state: store.state || '',
    },
    resolver: zodResolver(dataSchema),
    mode: 'onSubmit',
  });

  const isLoading = form.formState.isSubmitting;

  const onSubmit = (data: z.infer<typeof dataSchema>) => {
    store.updateState(data);
    setCurrentStep(3);
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 w-full">
        <Typography variant="h1" color="dark-bg" as="h1" className="mb-4 lg:mb-12 text-center">Insira suas Informações </Typography>

        <div className="flex flex-col gap-8">
          {/* Seção Dados Pessoais */}
          <div className="space-y-4">
            <Typography variant="h3" color="dark-bg" as="h2" className="text-left font-label mb-2">Dados Pessoais</Typography>

            <div className="grid grid-cols-2 gap-4">
              <FormField control={form.control} name="firstName" render={({ field }) => (
                <FormItem><FormLabel>Nome</FormLabel><FormControl><Input placeholder="João" {...field} /></FormControl><FormMessage /></FormItem>
              )} />
              <FormField control={form.control} name="lastName" render={({ field }) => (
                <FormItem><FormLabel>Sobrenome</FormLabel><FormControl><Input placeholder="Silva" {...field} /></FormControl><FormMessage /></FormItem>
              )} />
            </div>

            <FormField control={form.control} name="cpf" render={({ field }) => (
              <FormItem><FormLabel>CPF</FormLabel><FormControl><CpfInput placeholder="000.000.000-00" {...field} /></FormControl><FormMessage /></FormItem>
            )} />

            <FormField control={form.control} name="phone" render={({ field }) => (
              <FormItem><FormLabel>Telefone</FormLabel><FormControl><PhoneInput placeholder="(00) 00000-0000" {...field} /></FormControl><FormMessage /></FormItem>
            )} />
          </div>

          {/* Linha Divisória */}
          <div className="h-px w-full bg-white/20"></div>

          {/* Seção Endereço */}
          <div className="space-y-4">
            <Typography variant="h3" color="dark-bg" as="h2" className="text-left font-label mb-2">Endereço</Typography>

            <FormField control={form.control} name="street" render={({ field }) => (
              <FormItem><FormLabel>Rua</FormLabel><FormControl><Input placeholder="Nome da rua" {...field} /></FormControl><FormMessage /></FormItem>
            )} />

            <div className="grid grid-cols-2 gap-4">
              <FormField control={form.control} name="number" render={({ field }) => (
                <FormItem><FormLabel>Número</FormLabel><FormControl><Input placeholder="123" {...field} /></FormControl><FormMessage /></FormItem>
              )} />
              <FormField control={form.control} name="neighborhood" render={({ field }) => (
                <FormItem><FormLabel>Bairro</FormLabel><FormControl><Input placeholder="Bairro" {...field} /></FormControl><FormMessage /></FormItem>
              )} />
            </div>

            <FormField control={form.control} name="complement" render={({ field }) => (
              <FormItem><FormLabel>Complemento (opcional)</FormLabel><FormControl><Input placeholder="Apto, Sala..." {...field} /></FormControl><FormMessage /></FormItem>
            )} />

            <FormField control={form.control} name="cep" render={({ field }) => (
              <FormItem><FormLabel>CEP</FormLabel><FormControl><CepInput placeholder="00000-000" {...field} /></FormControl><FormMessage /></FormItem>
            )} />
            <div className="grid grid-cols-2 gap-4">
              <FormField control={form.control} name="city" render={({ field }) => (
                <FormItem><FormLabel>Cidade</FormLabel><FormControl><Input placeholder="Sua cidade" {...field} /></FormControl><FormMessage /></FormItem>
              )} />
              <FormField control={form.control} name="state" render={({ field }) => (
                <FormItem><FormLabel>Estado</FormLabel><FormControl><Input placeholder="Seu estado (Ex: SP)" {...field} /></FormControl><FormMessage /></FormItem>
              )} />
            </div>
          </div>
        </div>

        <Button
          type="submit"
          variant="auth"
          size="auth"
          className="mt-4"
          isLoading={isLoading}
        >
          Continuar
        </Button>
      </form>
    </Form>
  );
}

// Step 3: Password & Terms Form
function PasswordForm({ setModalState, closeModal }: StepProps) {
  const passwordSchema = baseRegisterSchema.pick({
    password: true, confirmPassword: true, agreeToTerms: true,
  }).refine((data) => data.password === data.confirmPassword, {
    message: "As senhas não coincidem", path: ["confirmPassword"],
  });

  const form = useForm({
    defaultValues: { password: '', confirmPassword: '', agreeToTerms: false },
    resolver: zodResolver(passwordSchema),
    mode: 'onSubmit',
  });

  const isLoading = form.formState.isSubmitting;
  const store = useRegisterStore();
  const { clearState } = store;

  const onSubmit = async (data: z.infer<typeof passwordSchema>) => {
    const fullData = { ...store, ...data };

    try {
      await axios.post('/api/auth/register', {
        registerToken: fullData.registerToken,
        email: fullData.email,
        password: data.password,
        name: `${fullData.firstName} ${fullData.lastName}`,
        phone: fullData.phone,
        cpf: fullData.cpf,
        address: {
          cep: fullData.cep,
          street: fullData.street,
          number: fullData.number,
          complement: fullData.complement,
          district: fullData.neighborhood,
          city: fullData.city,
          state: fullData.state,
        }
      });
    } catch (error) {
      const err = error as { response?: { data?: { code?: string; error?: string } } };
      const errCode = err.response?.data?.code;
      setModalState({
        isOpen: true,
        type: 'error',
        title: 'Erro no Cadastro',
        message: err.response?.data?.error || 'Erro interno',
        onConfirm: errCode === 'OAUTH_CONFLICT' ? () => { window.location.href = '/login'; } : closeModal
      });
      return;
    }

    setModalState({
      isOpen: true,
      type: 'success',
      title: 'Parabéns!',
      message: 'Sua conta foi criada com sucesso.',
      onConfirm: () => {
        clearState();
        closeModal();
        window.location.href = '/';
      }
    });
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 w-full">
        <Typography variant="h1" as="h1" color="dark-bg" className="mb-4 lg:mb-12 text-center">Crie uma senha</Typography>

        <FormField control={form.control} name="password" render={({ field }) => (
          <FormItem>
            <FormLabel>Senha</FormLabel>
            <FormControl>
              <PasswordInput placeholder="Sua senha" {...field} />
            </FormControl>
            <PasswordRequirements password={field.value} />
          </FormItem>
        )} />

        <FormField control={form.control} name="confirmPassword" render={({ field }) => (
          <FormItem><FormLabel>Confirme a senha</FormLabel><FormControl><PasswordInput placeholder="Repita a senha" {...field} /></FormControl><FormMessage /></FormItem>
        )} />

        <FormField
          control={form.control}
          name="agreeToTerms"
          render={({ field }) => (
            <FormItem className="flex flex-row items-start space-x-3 space-y-0 rounded-md border p-4 shadow-sm bg-white">
              <FormControl>
                <Checkbox checked={field.value} onCheckedChange={field.onChange} className="cursor-pointer" />
              </FormControl>
              <div className="space-y-1 leading-none">
                <FormLabel className="text-gray-900">
                  Li e concordo com os{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setModalState({
                        isOpen: true,
                        title: 'Termos de Uso',
                        type: 'info',
                        message: 'Este é um texto longo dos termos de uso. (No futuro, carregar de um arquivo markdown ou componente específico).',
                        onConfirm: closeModal,
                        confirmText: 'Li e Aceito'
                      });
                    }}
                    className="text-primary hover:underline cursor-pointer"
                  >
                    Termos de Uso
                  </button>
                </FormLabel>
                <FormMessage />
              </div>
            </FormItem>
          )}
        />

        <Button
          type="submit"
          variant="auth"
          size="auth"
          className="mt-6"
          isLoading={isLoading}
        >
          Concluir Cadastro
        </Button>
      </form>
    </Form>
  );
}

export function RegisterFlow() {
  const [currentStep, setCurrentStep] = useState(0);
  const authLayout = useAuthLayout();

  React.useEffect(() => {
    if (authLayout) {
      authLayout.setSteps(steps);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  React.useEffect(() => {
    if (authLayout) {
      authLayout.setCurrentStep(currentStep);
    }
  }, [currentStep, authLayout]);

  const [modalState, setModalState] = useState<ModalState>({ isOpen: false, title: '', message: '', type: 'info' });

  const closeModal = () => setModalState(prev => ({ ...prev, isOpen: false }));

  const stepProps: StepProps = { setCurrentStep, setModalState, closeModal };

  return (
    <div className="w-full flex flex-col items-center relative">
      {currentStep > 0 && (
        <button
          type="button"
          onClick={() => setCurrentStep(prev => prev - 1)}
          aria-label="Voltar"
          className="absolute top-0 left-0 p-2 text-gray-200 hover:text-white transition-colors cursor-pointer z-10"
        >
          <ArrowLeft className="w-6 h-6" />
        </button>
      )}
      <AnimatePresence mode="wait">
        <motion.div
          key={currentStep}
          initial={{ opacity: 0, x: 20 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -20 }}
          transition={{ duration: 0.3 }}
          className="w-full"
        >
          {currentStep === 0 && <EmailForm {...stepProps} />}
          {currentStep === 1 && <CodeForm {...stepProps} />}
          {currentStep === 2 && <DataForm {...stepProps} />}
          {currentStep === 3 && <PasswordForm {...stepProps} />}
        </motion.div>
      </AnimatePresence>

      <FeedbackModal
        isOpen={modalState.isOpen}
        onClose={closeModal}
        title={modalState.title}
        message={modalState.message}
        onConfirm={modalState.onConfirm}
        type={modalState.type}
      />
    </div>
  );
}
