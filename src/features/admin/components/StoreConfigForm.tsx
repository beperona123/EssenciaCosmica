'use client';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { Button } from '@/reusable/ui/button';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/reusable/ui/form';
import { Input } from '@/reusable/ui/input';
import { Checkbox } from '@/reusable/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/reusable/ui/select';
import { Typography } from '@/reusable/ui/typography';

const CNPJ_REGEX = /^\d{14}$|^\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}$/;
const CEP_REGEX = /^\d{8}$/;
const UF_REGEX = /^[A-Za-z]{2}$/;
const SERVICE_IDS_REGEX = /^\d+(,\d+)*$/;

export const storeConfigSchema = z.object({
  // Fiscal
  cnpj: z.string().regex(CNPJ_REGEX, 'CNPJ inválido (14 dígitos ou 00.000.000/0000-00)'),
  razaoSocial: z.string().min(1, 'Razão social é obrigatória'),
  nomeFantasia: z.string().optional(),
  inscricaoEstadual: z.string(),
  regimeTributario: z.coerce.number().int().refine((v) => [1, 2, 3, 4].includes(v), 'Regime tributário inválido'),
  logradouro: z.string(),
  numero: z.string(),
  complemento: z.string().optional(),
  bairro: z.string(),
  municipio: z.string(),
  municipioIbge: z.string().optional(),
  cep: z.string().regex(CEP_REGEX, 'CEP inválido (8 dígitos)'),
  uf: z.string().regex(UF_REGEX, 'UF inválida (2 letras)'),
  nfeAmbiente: z.enum(['homologacao', 'producao']),
  nfeSerie: z.coerce.number().int().positive('Série deve ser maior que 0'),
  // Transportadora
  superFreteEnvironment: z.enum(['sandbox', 'production']),
  superFreteFromCep: z.string().regex(CEP_REGEX, 'CEP inválido (8 dígitos)'),
  superFretePlatformName: z.string(),
  superFreteContactEmail: z.string().email('E-mail inválido'),
  defaultServiceIds: z.string().regex(SERVICE_IDS_REGEX, 'Lista de serviços inválida (ex: 1,2,17)'),
  insuranceDefaultEnabled: z.boolean(),
  // Notificações
  adminNotificationEmail: z.string().email('E-mail inválido').optional().or(z.literal('')),
  // Redes Sociais / Contato
  whatsappUrl: z.string().url('URL inválida').optional().or(z.literal('')),
  instagramUrl: z.string().url('URL inválida').optional().or(z.literal('')),
  tiktokUrl: z.string().url('URL inválida').optional().or(z.literal('')),
  contactEmail: z.string().email('E-mail inválido').optional().or(z.literal('')),
  // Ajustes
  packingFillFactor: z.coerce.number().min(1, 'Fator de ocupação deve ser maior ou igual a 1'),
  packingMaxBoxes: z.coerce.number().int().min(1, 'Máximo de caixas deve ser maior ou igual a 1'),
  walletLowBalanceThreshold: z.string().optional(),
  concurrentLabelCap: z.coerce.number().int().min(1, 'Limite deve ser maior ou igual a 1'),
});

export type StoreConfigFormValues = z.infer<typeof storeConfigSchema>;

const REGIME_TRIBUTARIO_OPTIONS = [
  { value: '1', label: '1 — Simples Nacional' },
  { value: '2', label: '2 — Simples Nacional, excesso de sublimite' },
  { value: '3', label: '3 — Regime Normal' },
  { value: '4', label: '4 — MEI' },
];

interface StoreConfigFormProps {
  initialData?: Partial<StoreConfigFormValues>;
  onSubmit: (data: StoreConfigFormValues) => void;
  isLoading?: boolean;
  submitLabel?: string;
}

export function StoreConfigForm({
  initialData,
  onSubmit,
  isLoading = false,
  submitLabel = 'Salvar',
}: StoreConfigFormProps) {
  const form = useForm<z.input<typeof storeConfigSchema>, unknown, StoreConfigFormValues>({
    resolver: zodResolver(storeConfigSchema),
    defaultValues: {
      cnpj: initialData?.cnpj ?? '',
      razaoSocial: initialData?.razaoSocial ?? '',
      nomeFantasia: initialData?.nomeFantasia ?? '',
      inscricaoEstadual: initialData?.inscricaoEstadual ?? '',
      regimeTributario: initialData?.regimeTributario ?? 1,
      logradouro: initialData?.logradouro ?? '',
      numero: initialData?.numero ?? '',
      complemento: initialData?.complemento ?? '',
      bairro: initialData?.bairro ?? '',
      municipio: initialData?.municipio ?? '',
      municipioIbge: initialData?.municipioIbge ?? '',
      cep: initialData?.cep ?? '',
      uf: initialData?.uf ?? '',
      nfeAmbiente: initialData?.nfeAmbiente ?? 'homologacao',
      nfeSerie: initialData?.nfeSerie ?? 1,
      superFreteEnvironment: initialData?.superFreteEnvironment ?? 'sandbox',
      superFreteFromCep: initialData?.superFreteFromCep ?? '',
      superFretePlatformName: initialData?.superFretePlatformName ?? '',
      superFreteContactEmail: initialData?.superFreteContactEmail ?? '',
      defaultServiceIds: initialData?.defaultServiceIds ?? '',
      insuranceDefaultEnabled: initialData?.insuranceDefaultEnabled ?? false,
      adminNotificationEmail: initialData?.adminNotificationEmail ?? '',
      whatsappUrl: initialData?.whatsappUrl ?? '',
      instagramUrl: initialData?.instagramUrl ?? '',
      tiktokUrl: initialData?.tiktokUrl ?? '',
      contactEmail: initialData?.contactEmail ?? '',
      packingFillFactor: initialData?.packingFillFactor ?? 1.3,
      packingMaxBoxes: initialData?.packingMaxBoxes ?? 3,
      walletLowBalanceThreshold: initialData?.walletLowBalanceThreshold ?? '',
      concurrentLabelCap: initialData?.concurrentLabelCap ?? 5,
    },
  });

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-10 max-w-3xl">
        {/* Fiscal */}
        <section className="space-y-5">
          <Typography as="h3" variant="h3" color="light-bg" className="text-umber">Fiscal</Typography>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <FormField
              control={form.control}
              name="cnpj"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-umber">CNPJ *</FormLabel>
                  <FormControl>
                    <Input placeholder="00.000.000/0001-00" {...field} className="text-umber border-umber" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="regimeTributario"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-umber">Regime Tributário *</FormLabel>
                  <Select onValueChange={(v) => field.onChange(Number(v))} defaultValue={String(field.value)}>
                    <FormControl>
                      <SelectTrigger className="text-umber border-umber" aria-label="Regime Tributário">
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {REGIME_TRIBUTARIO_OPTIONS.map((o) => (
                        <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <FormField
              control={form.control}
              name="razaoSocial"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-umber">Razão Social *</FormLabel>
                  <FormControl>
                    <Input {...field} className="text-umber border-umber" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="nomeFantasia"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-umber">Nome Fantasia</FormLabel>
                  <FormControl>
                    <Input {...field} className="text-umber border-umber" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <FormField
              control={form.control}
              name="inscricaoEstadual"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-umber">Inscrição Estadual</FormLabel>
                  <FormControl>
                    <Input {...field} className="text-umber border-umber" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="nfeSerie"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-umber">Série da NF-e *</FormLabel>
                  <FormControl>
                    <Input type="number" min="1" {...field} value={field.value as string | number} className="text-umber border-umber" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <FormField
              control={form.control}
              name="logradouro"
              render={({ field }) => (
                <FormItem className="md:col-span-2">
                  <FormLabel className="text-umber">Logradouro</FormLabel>
                  <FormControl>
                    <Input {...field} className="text-umber border-umber" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="numero"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-umber">Número</FormLabel>
                  <FormControl>
                    <Input {...field} className="text-umber border-umber" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <FormField
              control={form.control}
              name="complemento"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-umber">Complemento</FormLabel>
                  <FormControl>
                    <Input {...field} className="text-umber border-umber" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="bairro"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-umber">Bairro</FormLabel>
                  <FormControl>
                    <Input {...field} className="text-umber border-umber" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <FormField
              control={form.control}
              name="municipio"
              render={({ field }) => (
                <FormItem className="md:col-span-2">
                  <FormLabel className="text-umber">Município</FormLabel>
                  <FormControl>
                    <Input {...field} className="text-umber border-umber" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="municipioIbge"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-umber">Cód. IBGE</FormLabel>
                  <FormControl>
                    <Input {...field} className="text-umber border-umber" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="uf"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-umber">UF *</FormLabel>
                  <FormControl>
                    <Input maxLength={2} placeholder="SP" {...field} className="text-umber border-umber" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <FormField
              control={form.control}
              name="cep"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-umber">CEP do emitente *</FormLabel>
                  <FormControl>
                    <Input placeholder="00000000" {...field} className="text-umber border-umber" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="nfeAmbiente"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-umber">Ambiente NF-e *</FormLabel>
                  <Select onValueChange={field.onChange} defaultValue={field.value}>
                    <FormControl>
                      <SelectTrigger className="text-umber border-umber" aria-label="Ambiente NF-e">
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="homologacao">Homologação</SelectItem>
                      <SelectItem value="producao">Produção</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>
        </section>

        {/* Transportadora */}
        <section className="space-y-5">
          <Typography as="h3" variant="h3" color="light-bg" className="text-umber">Transportadora</Typography>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <FormField
              control={form.control}
              name="superFreteFromCep"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-umber">CEP de origem (SuperFrete) *</FormLabel>
                  <FormControl>
                    <Input placeholder="00000000" {...field} className="text-umber border-umber" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="superFreteEnvironment"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-umber">Ambiente SuperFrete *</FormLabel>
                  <Select onValueChange={field.onChange} defaultValue={field.value}>
                    <FormControl>
                      <SelectTrigger className="text-umber border-umber" aria-label="Ambiente SuperFrete">
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="sandbox">Sandbox</SelectItem>
                      <SelectItem value="production">Produção</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <FormField
              control={form.control}
              name="superFretePlatformName"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-umber">Nome da plataforma</FormLabel>
                  <FormControl>
                    <Input {...field} className="text-umber border-umber" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="superFreteContactEmail"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-umber">E-mail de contato</FormLabel>
                  <FormControl>
                    <Input type="email" {...field} className="text-umber border-umber" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
            <FormField
              control={form.control}
              name="defaultServiceIds"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-umber">Serviços padrão (IDs separados por vírgula)</FormLabel>
                  <FormControl>
                    <Input placeholder="1,2,17" {...field} className="text-umber border-umber" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="insuranceDefaultEnabled"
              render={({ field }) => (
                <FormItem>
                  <div className="flex items-center gap-2 mt-1">
                    <Checkbox
                      id="config-insurance-default"
                      checked={field.value}
                      onCheckedChange={(checked) => field.onChange(checked === true)}
                    />
                    <Typography asChild variant="body" color="light-bg" className="text-sm text-umber">
                      <label htmlFor="config-insurance-default">Seguro habilitado por padrão</label>
                    </Typography>
                  </div>
                </FormItem>
              )}
            />
          </div>
        </section>

        {/* Notificações */}
        <section className="space-y-5">
          <Typography as="h3" variant="h3" color="light-bg" className="text-umber">Notificações</Typography>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <FormField
              control={form.control}
              name="adminNotificationEmail"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-umber">E-mail de notificações do admin</FormLabel>
                  <FormControl>
                    <Input type="email" placeholder="Opcional" {...field} className="text-umber border-umber" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>
        </section>

        {/* Redes Sociais / Contato */}
        <section className="space-y-5">
          <Typography as="h3" variant="h3" color="light-bg" className="text-umber">Redes Sociais / Contato</Typography>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <FormField
              control={form.control}
              name="whatsappUrl"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-umber">URL do WhatsApp</FormLabel>
                  <FormControl>
                    <Input type="url" placeholder="https://wa.me/..." {...field} className="text-umber border-umber" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="instagramUrl"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-umber">URL do Instagram</FormLabel>
                  <FormControl>
                    <Input type="url" placeholder="https://instagram.com/..." {...field} className="text-umber border-umber" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>
          
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <FormField
              control={form.control}
              name="tiktokUrl"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-umber">URL do TikTok</FormLabel>
                  <FormControl>
                    <Input type="url" placeholder="https://tiktok.com/@..." {...field} className="text-umber border-umber" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="contactEmail"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-umber">E-mail de Contato Público</FormLabel>
                  <FormControl>
                    <Input type="email" placeholder="contato@..." {...field} className="text-umber border-umber" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>
        </section>

        {/* Ajustes */}
        <section className="space-y-5">
          <Typography as="h3" variant="h3" color="light-bg" className="text-umber">Ajustes</Typography>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <FormField
              control={form.control}
              name="packingFillFactor"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-umber">Fator de ocupação da embalagem</FormLabel>
                  <FormControl>
                    <Input type="number" step="0.01" min="1" {...field} value={field.value as string | number} className="text-umber border-umber" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="packingMaxBoxes"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-umber">Máximo de caixas por pedido</FormLabel>
                  <FormControl>
                    <Input type="number" min="1" {...field} value={field.value as string | number} className="text-umber border-umber" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <FormField
              control={form.control}
              name="walletLowBalanceThreshold"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-umber">Alerta de saldo baixo (R$)</FormLabel>
                  <FormControl>
                    <Input type="number" step="0.01" min="0" placeholder="Opcional" {...field} className="text-umber border-umber" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="concurrentLabelCap"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-umber">Limite de etiquetas simultâneas</FormLabel>
                  <FormControl>
                    <Input type="number" min="1" {...field} value={field.value as string | number} className="text-umber border-umber" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>
        </section>

        <Button type="submit" disabled={isLoading} isLoading={isLoading}>
          {submitLabel}
        </Button>
      </form>
    </Form>
  );
}
