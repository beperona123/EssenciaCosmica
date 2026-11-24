'use client';
import { useForm } from 'react-hook-form';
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
import { Checkbox } from '@/reusable/ui/checkbox';
import { Typography } from '@/reusable/ui/typography';

export const packagingSchema = z.object({
  name: z.string().trim().min(1, 'Nome é obrigatório').max(100, 'Nome deve ter no máximo 100 caracteres'),
  innerHeightMm: z.coerce.number().int().positive('Altura interna deve ser maior que 0'),
  innerWidthMm: z.coerce.number().int().positive('Largura interna deve ser maior que 0'),
  innerLengthMm: z.coerce.number().int().positive('Comprimento interno deve ser maior que 0'),
  maxWeightGrams: z.coerce.number().int().positive('Peso máximo deve ser maior que 0'),
  emptyWeightGrams: z.coerce.number().int().min(0, 'Peso da embalagem vazia não pode ser negativo'),
  isActive: z.boolean(),
  sortOrder: z.coerce.number().int().default(0),
});

export type PackagingFormValues = z.infer<typeof packagingSchema>;

interface PackagingFormProps {
  initialData?: Partial<PackagingFormValues>;
  onSubmit: (data: PackagingFormValues) => void;
  isLoading?: boolean;
  submitLabel?: string;
}

export function PackagingForm({
  initialData,
  onSubmit,
  isLoading = false,
  submitLabel = 'Salvar',
}: PackagingFormProps) {
  const form = useForm<z.input<typeof packagingSchema>, unknown, PackagingFormValues>({
    resolver: zodResolver(packagingSchema),
    defaultValues: {
      name: initialData?.name ?? '',
      innerHeightMm: initialData?.innerHeightMm !== undefined ? String(initialData.innerHeightMm) : '',
      innerWidthMm: initialData?.innerWidthMm !== undefined ? String(initialData.innerWidthMm) : '',
      innerLengthMm: initialData?.innerLengthMm !== undefined ? String(initialData.innerLengthMm) : '',
      maxWeightGrams: initialData?.maxWeightGrams !== undefined ? String(initialData.maxWeightGrams) : '',
      emptyWeightGrams: initialData?.emptyWeightGrams !== undefined ? String(initialData.emptyWeightGrams) : '0',
      isActive: initialData?.isActive ?? true,
      sortOrder: initialData?.sortOrder ?? 0,
    },
  });

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5 max-w-2xl">

        {/* Nome */}
        <FormField
          control={form.control}
          name="name"
          render={({ field }) => (
            <FormItem>
              <FormLabel className="text-umber">Nome *</FormLabel>
              <FormControl>
                <Input placeholder="Ex: Caixa Padrão P" {...field} className="text-umber border-umber" />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        {/* Dimensões internas */}
        <div>
          <Typography as="p" variant="body" color="light-bg" className="text-sm font-medium text-umber mb-2">
            Dimensões internas (mm)
          </Typography>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <FormField
              control={form.control}
              name="innerHeightMm"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-umber">Altura *</FormLabel>
                  <div className="relative flex items-center">
                    <FormControl>
                      <Input
                        inputMode="numeric"
                        placeholder="Ex: 100"
                        {...field}
                        value={field.value !== undefined ? String(field.value) : ''}
                        onChange={(e) => field.onChange(e.target.value.replace(/\D/g, ''))}
                        className="text-umber border-umber pr-10"
                      />
                    </FormControl>
                    <Typography as="span" variant="body" color="light-bg" className="absolute right-3 text-sm lg:text-sm font-normal text-umber/75 pointer-events-none select-none">mm</Typography>
                  </div>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="innerWidthMm"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-umber">Largura *</FormLabel>
                  <div className="relative flex items-center">
                    <FormControl>
                      <Input
                        inputMode="numeric"
                        placeholder="Ex: 150"
                        {...field}
                        value={field.value !== undefined ? String(field.value) : ''}
                        onChange={(e) => field.onChange(e.target.value.replace(/\D/g, ''))}
                        className="text-umber border-umber pr-10"
                      />
                    </FormControl>
                    <Typography as="span" variant="body" color="light-bg" className="absolute right-3 text-sm lg:text-sm font-normal text-umber/75 pointer-events-none select-none">mm</Typography>
                  </div>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="innerLengthMm"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-umber">Comprimento *</FormLabel>
                  <div className="relative flex items-center">
                    <FormControl>
                      <Input
                        inputMode="numeric"
                        placeholder="Ex: 200"
                        {...field}
                        value={field.value !== undefined ? String(field.value) : ''}
                        onChange={(e) => field.onChange(e.target.value.replace(/\D/g, ''))}
                        className="text-umber border-umber pr-10"
                      />
                    </FormControl>
                    <Typography as="span" variant="body" color="light-bg" className="absolute right-3 text-sm lg:text-sm font-normal text-umber/75 pointer-events-none select-none">mm</Typography>
                  </div>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>
        </div>

        {/* Pesos */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FormField
            control={form.control}
            name="maxWeightGrams"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-umber">Peso máximo (caixa + itens) *</FormLabel>
                <div className="relative flex items-center">
                  <FormControl>
                    <Input
                      inputMode="numeric"
                      placeholder="Ex: 2000"
                      {...field}
                      value={field.value !== undefined ? String(field.value) : ''}
                      onChange={(e) => field.onChange(e.target.value.replace(/\D/g, ''))}
                      className="text-umber border-umber pr-8"
                    />
                  </FormControl>
                  <Typography as="span" variant="body" color="light-bg" className="absolute right-3 text-sm lg:text-sm font-normal text-umber/75 pointer-events-none select-none">g</Typography>
                </div>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="emptyWeightGrams"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-umber">Peso da embalagem vazia (g)</FormLabel>
                <div className="relative flex items-center">
                  <FormControl>
                    <Input
                      inputMode="numeric"
                      placeholder="Ex: 100"
                      {...field}
                      value={field.value !== undefined ? String(field.value) : ''}
                      onChange={(e) => field.onChange(e.target.value.replace(/\D/g, ''))}
                      className="text-umber border-umber pr-8"
                    />
                  </FormControl>
                  <Typography as="span" variant="body" color="light-bg" className="absolute right-3 text-sm lg:text-sm font-normal text-umber/75 pointer-events-none select-none">g</Typography>
                </div>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>

        {/* Status */}
        <div>
          <FormField
            control={form.control}
            name="isActive"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-umber">Status</FormLabel>
                <div className="flex items-center gap-2 mt-1">
                  <Checkbox
                    id="packaging-is-active"
                    checked={field.value}
                    onCheckedChange={(checked) => field.onChange(checked === true)}
                  />
                  <Typography asChild variant="body" color="light-bg" className="text-sm text-umber">
                    <label htmlFor="packaging-is-active">Ativa (disponível para o solver de empacotamento)</label>
                  </Typography>
                </div>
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
