'use client';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { Button } from '@/reusable/ui/button';
import { AdminFormActions } from './AdminFormActions';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/reusable/ui/form';
import { Input } from '@/reusable/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/reusable/ui/select';
import { Typography } from '@/reusable/ui/typography';

export const promotionSchema = z.object({
  name: z.string().min(1, 'Nome é obrigatório'),
  isAutomatic: z.boolean().default(false),
  code: z.string().optional(),
  discountType: z.enum(['PERCENTAGE', 'FIXED']),
  value: z.coerce.number().positive('Valor deve ser positivo'),
  targetType: z.enum(['CART_TOTAL', 'SPECIFIC_PRODUCT']),
  targetProductId: z.string().optional(),
  minimumSubtotal: z.string().optional(),
  minimumQuantity: z.string().optional(),
  usageLimit: z.string().optional(),
  usageLimitPerUser: z.string().optional(),
  stackable: z.boolean().default(true),
  isActive: z.boolean().default(true),
  expirationDate: z.string().optional(),
});

export type PromotionFormValues = z.infer<typeof promotionSchema>;

interface Product { id: string; name: string; }

interface PromotionFormProps {
  initialData?: Partial<PromotionFormValues>;
  products: Product[];
  onSubmit: (data: PromotionFormValues) => void;
  isLoading?: boolean;
  submitLabel?: string;
}

const SectionHeader = ({ children }: { children: React.ReactNode }) => (
  <div className="border-b border-umber pb-2 mb-4">
    <Typography variant="h4" color="light-bg" className="text-umber">{children}</Typography>
  </div>
);

export function PromotionForm({ initialData, products, onSubmit, isLoading = false, submitLabel = 'Salvar' }: PromotionFormProps) {
  const form = useForm<z.input<typeof promotionSchema>, unknown, PromotionFormValues>({
    resolver: zodResolver(promotionSchema),
    defaultValues: {
      name: initialData?.name ?? '',
      isAutomatic: initialData?.isAutomatic ?? false,
      code: initialData?.code ?? '',
      discountType: initialData?.discountType ?? 'PERCENTAGE',
      value: initialData?.value ?? 0,
      targetType: initialData?.targetType ?? 'CART_TOTAL',
      targetProductId: initialData?.targetProductId ?? '',
      minimumSubtotal: initialData?.minimumSubtotal ?? '',
      minimumQuantity: initialData?.minimumQuantity ?? '',
      usageLimit: initialData?.usageLimit ?? '',
      usageLimitPerUser: initialData?.usageLimitPerUser ?? '',
      stackable: initialData?.stackable ?? true,
      isActive: initialData?.isActive ?? true,
      expirationDate: initialData?.expirationDate
        ? new Date(initialData.expirationDate).toISOString().slice(0, 16)
        : '',
    },
  });

  const isAutomatic = useWatch({ control: form.control, name: 'isAutomatic' });
  const targetType = useWatch({ control: form.control, name: 'targetType' });
  const discountType = useWatch({ control: form.control, name: 'discountType' });

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-8 max-w-2xl">

        {/* Identificação */}
        <div>
          <SectionHeader>Identificação</SectionHeader>
          <div className="space-y-4">
            <FormField control={form.control} name="name" render={({ field }) => (
              <FormItem>
                <FormLabel className="text-umber">Nome *</FormLabel>
                <FormControl><Input placeholder="Nome da promoção" {...field} className="text-umber border-umber" /></FormControl>
                <FormMessage />
              </FormItem>
            )} />

            {/* Aplicação */}
            <FormField control={form.control} name="isAutomatic" render={({ field }) => (
              <FormItem>
                <FormLabel className="text-umber">Aplicação</FormLabel>
                <div className="flex gap-4 mt-1">
                  <label className="flex items-center gap-2 cursor-pointer text-sm text-umber">
                    <input
                      type="radio"
                      checked={!field.value}
                      onChange={() => field.onChange(false)}
                      className="accent-primary"
                    />
                    Código de cupom
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer text-sm text-umber">
                    <input
                      type="radio"
                      checked={!!field.value}
                      onChange={() => field.onChange(true)}
                      className="accent-primary"
                    />
                    Automática
                  </label>
                </div>
                <FormMessage />
              </FormItem>
            )} />

            {!isAutomatic && (
              <FormField control={form.control} name="code" render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-umber">Código *</FormLabel>
                  <FormControl><Input placeholder="PROMO10" {...field} className="text-umber border-umber uppercase" /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
            )}
          </div>
        </div>

        {/* Desconto */}
        <div>
          <SectionHeader>Desconto</SectionHeader>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <FormField control={form.control} name="discountType" render={({ field }) => (
              <FormItem>
                <FormLabel className="text-umber">Tipo *</FormLabel>
                <Select onValueChange={field.onChange} defaultValue={field.value}>
                  <FormControl>
                    <SelectTrigger className="text-umber border-umber"><SelectValue /></SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    <SelectItem value="PERCENTAGE">Percentual (%)</SelectItem>
                    <SelectItem value="FIXED">Valor Fixo (R$)</SelectItem>
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )} />
            <FormField control={form.control} name="value" render={({ field }) => (
              <FormItem>
                <FormLabel className="text-umber">Valor * {discountType === 'PERCENTAGE' ? '(%)' : '(R$)'}</FormLabel>
                <FormControl>
                  <Input type="number" step="0.01" min="0.01"
                    max={discountType === 'PERCENTAGE' ? '100' : undefined}
                    {...field} value={field.value as string | number} className="text-umber border-umber"
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )} />
          </div>
        </div>

        {/* Target */}
        <div>
          <SectionHeader>Alvo</SectionHeader>
          <div className="space-y-4">
            <FormField control={form.control} name="targetType" render={({ field }) => (
              <FormItem>
                <FormLabel className="text-umber">Aplica sobre</FormLabel>
                <div className="flex gap-4 mt-1">
                  <label className="flex items-center gap-2 cursor-pointer text-sm text-umber">
                    <input type="radio" checked={field.value === 'CART_TOTAL'} onChange={() => field.onChange('CART_TOTAL')} className="accent-primary" />
                    Carrinho inteiro
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer text-sm text-umber">
                    <input type="radio" checked={field.value === 'SPECIFIC_PRODUCT'} onChange={() => field.onChange('SPECIFIC_PRODUCT')} className="accent-primary" />
                    Produto específico
                  </label>
                </div>
              </FormItem>
            )} />

            {targetType === 'SPECIFIC_PRODUCT' && (
              <FormField control={form.control} name="targetProductId" render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-umber">Produto alvo *</FormLabel>
                  <Select onValueChange={field.onChange} defaultValue={field.value}>
                    <FormControl>
                      <SelectTrigger className="text-umber border-umber"><SelectValue placeholder="Selecione..." /></SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {products.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )} />
            )}
          </div>
        </div>

        {/* Condições */}
        <div>
          <SectionHeader>Condições (opcional)</SectionHeader>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <FormField control={form.control} name="minimumSubtotal" render={({ field }) => (
              <FormItem>
                <FormLabel className="text-umber">Subtotal mínimo (R$)</FormLabel>
                <FormControl><Input type="number" step="0.01" min="0.01" placeholder="Opcional" {...field} className="text-umber border-umber" /></FormControl>
                <FormMessage />
              </FormItem>
            )} />
            <FormField control={form.control} name="minimumQuantity" render={({ field }) => (
              <FormItem>
                <FormLabel className="text-umber">Quantidade mínima</FormLabel>
                <FormControl><Input type="number" min="1" placeholder="Opcional" {...field} className="text-umber border-umber" /></FormControl>
                <FormMessage />
              </FormItem>
            )} />
          </div>
        </div>

        {/* Limites de uso */}
        <div>
          <SectionHeader>Limites de uso (opcional)</SectionHeader>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <FormField control={form.control} name="usageLimit" render={({ field }) => (
              <FormItem>
                <FormLabel className="text-umber">Limite total de usos</FormLabel>
                <FormControl><Input type="number" min="1" placeholder="Ilimitado" {...field} className="text-umber border-umber" /></FormControl>
                <FormMessage />
              </FormItem>
            )} />
            <FormField control={form.control} name="usageLimitPerUser" render={({ field }) => (
              <FormItem>
                <FormLabel className="text-umber">Limite por cliente</FormLabel>
                <FormControl><Input type="number" min="1" placeholder="Ilimitado" {...field} className="text-umber border-umber" /></FormControl>
                <FormMessage />
              </FormItem>
            )} />
          </div>
          <div className="mt-4">
            <FormField control={form.control} name="stackable" render={({ field }) => (
              <FormItem>
                <FormLabel className="text-umber">Acumula com outras promoções</FormLabel>
                <div className="flex gap-4 mt-1">
                  <label className="flex items-center gap-2 cursor-pointer text-sm text-umber">
                    <input type="radio" checked={!!field.value} onChange={() => field.onChange(true)} className="accent-primary" />
                    Sim
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer text-sm text-umber">
                    <input type="radio" checked={!field.value} onChange={() => field.onChange(false)} className="accent-primary" />
                    Não (exclusiva)
                  </label>
                </div>
                <FormMessage />
              </FormItem>
            )} />
          </div>
        </div>

        {/* Vigência */}
        <div>
          <SectionHeader>Vigência</SectionHeader>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <FormField control={form.control} name="isActive" render={({ field }) => (
              <FormItem>
                <FormLabel className="text-umber">Status</FormLabel>
                <div className="flex gap-4 mt-1">
                  <label className="flex items-center gap-2 cursor-pointer text-sm text-umber">
                    <input type="radio" checked={!!field.value} onChange={() => field.onChange(true)} className="accent-primary" />
                    Ativa
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer text-sm text-umber">
                    <input type="radio" checked={!field.value} onChange={() => field.onChange(false)} className="accent-primary" />
                    Inativa
                  </label>
                </div>
              </FormItem>
            )} />
            <FormField control={form.control} name="expirationDate" render={({ field }) => (
              <FormItem>
                <FormLabel className="text-umber">Data de expiração</FormLabel>
                <FormControl><Input type="datetime-local" {...field} className="text-umber border-umber" /></FormControl>
                <FormMessage />
              </FormItem>
            )} />
          </div>
        </div>

        <AdminFormActions>
          <Button type="submit" variant="default" disabled={isLoading} isLoading={isLoading}>
            <Typography
              as="span"
              variant="label"
              color="light-bg"
              className="text-[color:var(--color-text-on-image-dark)] normal-case tracking-normal"
            >
              {submitLabel}
            </Typography>
          </Button>
        </AdminFormActions>
      </form>
    </Form>
  );
}
