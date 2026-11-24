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

export const batchSchema = z.object({
  productId: z.string().uuid('Produto é obrigatório'),
  totalQuantity: z.coerce.number().int().min(1, 'Quantidade total deve ser maior que 0'),
  availableQuantity: z.coerce.number().int().min(0, 'Quantidade disponível deve ser >= 0'),
  preSalePrice: z.string().optional(),
  regularPrice: z.coerce.number().positive('Preço regular é obrigatório'),
  launchDate: z.string().optional(),
  status: z.enum(['DRAFT', 'PRE_SALE', 'ACTIVE', 'SOLD_OUT']),
});

export type BatchFormValues = z.infer<typeof batchSchema>;

const STATUS_OPTIONS = [
  { value: 'DRAFT', label: 'Rascunho' },
  { value: 'PRE_SALE', label: 'Pré-venda' },
  { value: 'ACTIVE', label: 'Ativo' },
  { value: 'SOLD_OUT', label: 'Esgotado' },
];

interface Product {
  id: string;
  name: string;
}

interface BatchFormProps {
  initialData?: Partial<BatchFormValues>;
  products: Product[];
  onSubmit: (data: BatchFormValues) => void;
  isLoading?: boolean;
  submitLabel?: string;
  disableProductSelect?: boolean;
}

export function BatchForm({
  initialData,
  products,
  onSubmit,
  isLoading = false,
  submitLabel = 'Salvar',
  disableProductSelect = false,
}: BatchFormProps) {
  const form = useForm<z.input<typeof batchSchema>, unknown, BatchFormValues>({
    resolver: zodResolver(batchSchema),
    defaultValues: {
      productId: initialData?.productId ?? '',
      totalQuantity: initialData?.totalQuantity ?? 1,
      availableQuantity: initialData?.availableQuantity ?? 1,
      preSalePrice: initialData?.preSalePrice ?? '',
      regularPrice: initialData?.regularPrice ?? 0,
      launchDate: initialData?.launchDate
        ? new Date(initialData.launchDate).toISOString().slice(0, 16)
        : '',
      status: initialData?.status ?? 'DRAFT',
    },
  });

  const currentStatus = useWatch({ control: form.control, name: 'status' }) ?? initialData?.status ?? 'DRAFT';
  const isPreSale = currentStatus === 'PRE_SALE';

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5 max-w-2xl">

        {/* Produto */}
        <FormField
          control={form.control}
          name="productId"
          render={({ field }) => (
            <FormItem>
              <FormLabel className="text-umber">Produto *</FormLabel>
              <Select
                onValueChange={field.onChange}
                defaultValue={field.value}
                disabled={disableProductSelect}
              >
                <FormControl>
                  <SelectTrigger className="text-umber border-umber">
                    <SelectValue placeholder="Selecione um produto..." />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  {products.map((p) => (
                    <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FormMessage />
            </FormItem>
          )}
        />

        {/* Quantidades */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FormField
            control={form.control}
            name="totalQuantity"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-umber">Quantidade Total *</FormLabel>
                <FormControl>
                  <Input type="number" min="1" {...field} value={field.value as string | number} className="text-umber border-umber" />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="availableQuantity"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-umber">Quantidade Disponível *</FormLabel>
                <FormControl>
                  <Input type="number" min="0" {...field} value={field.value as string | number} className="text-umber border-umber" />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>

        {/* Preços */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FormField
            control={form.control}
            name="regularPrice"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-umber">Preço Regular (R$) *</FormLabel>
                <FormControl>
                  <Input type="number" step="0.01" min="0.01" {...field} value={field.value as string | number} className="text-umber border-umber" />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="preSalePrice"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-umber">Preço Pré-venda (R$)</FormLabel>
                <FormControl>
                  <Input type="number" step="0.01" min="0.01" placeholder="Opcional" {...field} className="text-umber border-umber" />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>

        {/* Data de Lançamento + Status */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FormField
            control={form.control}
            name="launchDate"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-umber">Data de Lançamento</FormLabel>
                <FormControl>
                  <Input
                    type="datetime-local"
                    {...field}
                    disabled={!isPreSale}
                    className="text-umber border-umber disabled:opacity-50 disabled:cursor-not-allowed"
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="status"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-umber">Status *</FormLabel>
                <Select onValueChange={field.onChange} defaultValue={field.value}>
                  <FormControl>
                    <SelectTrigger className="text-umber border-umber">
                      <SelectValue />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    {STATUS_OPTIONS.map((s) => (
                      <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>

        <AdminFormActions>
          <Button type="submit" disabled={isLoading || form.formState.isSubmitting} isLoading={isLoading}>
            {submitLabel}
          </Button>
        </AdminFormActions>
      </form>
    </Form>
  );
}
