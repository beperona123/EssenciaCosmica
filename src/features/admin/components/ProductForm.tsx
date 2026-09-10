'use client';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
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
import { Typography } from '@/reusable/ui/typography';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/reusable/ui/select';
import {
  PRODUCT_CATEGORIES,
  productFormSchema,
  type ProductFormValues,
} from '@/features/admin/schemas/product.schema';

export { productFormSchema, type ProductFormValues };

interface ProductFormProps {
  initialData?: Partial<ProductFormValues>;
  onSubmit: (data: ProductFormValues) => void;
  isLoading?: boolean;
  submitLabel?: string;
}

export function ProductForm({
  initialData,
  onSubmit,
  isLoading = false,
  submitLabel = 'Salvar',
}: ProductFormProps) {
  const form = useForm<ProductFormValues>({
    resolver: zodResolver(productFormSchema),
    defaultValues: {
      name: initialData?.name ?? '',
      category: initialData?.category ?? '',
      tarotCard: initialData?.tarotCard ?? '',
      subtitle: initialData?.subtitle ?? '',
      description: initialData?.description ?? '',
      ingredients: initialData?.ingredients ?? '',
      volume: initialData?.volume ?? '',
      fragrance: initialData?.fragrance ?? '',
      ritualGuidance: initialData?.ritualGuidance ?? '',
      weightGrams: initialData?.weightGrams ?? '',
      heightMm: initialData?.heightMm ?? '',
      widthMm: initialData?.widthMm ?? '',
      lengthMm: initialData?.lengthMm ?? '',
      ncm: initialData?.ncm ?? '',
      cfop: initialData?.cfop ?? '',
      originCode: initialData?.originCode ?? '',
      unidadeComercial: initialData?.unidadeComercial ?? '',
    },
  });

  const physicalFiscalFields: Array<{
    name: keyof ProductFormValues;
    label: string;
    placeholder: string;
  }> = [
    { name: 'weightGrams', label: 'Peso (g) *', placeholder: 'Ex: 150' },
    { name: 'heightMm', label: 'Altura (mm) *', placeholder: 'Ex: 110' },
    { name: 'widthMm', label: 'Largura (mm) *', placeholder: 'Ex: 60' },
    { name: 'lengthMm', label: 'Comprimento (mm) *', placeholder: 'Ex: 60' },
    { name: 'ncm', label: 'NCM *', placeholder: '8 dígitos' },
    { name: 'cfop', label: 'CFOP *', placeholder: '4 dígitos (venda no estado)' },
    { name: 'originCode', label: 'Origem (ICMS) *', placeholder: '0 a 8' },
    { name: 'unidadeComercial', label: 'Unidade comercial *', placeholder: 'Ex: UN' },
  ];

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5 max-w-2xl">

        {/* Row: Nome + Tarot Card */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FormField
            control={form.control}
            name="name"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-umber">Nome *</FormLabel>
                <FormControl>
                  <Input variant="onLightBG" placeholder="Nome do produto" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="tarotCard"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-umber">Tarot Card *</FormLabel>
                <FormControl>
                  <Input variant="onLightBG" placeholder="Ex: A Estrela" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>

        {/* Row: Categoria + Subtitle */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FormField
            control={form.control}
            name="category"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-umber">Categoria *</FormLabel>
                <Select onValueChange={field.onChange} defaultValue={field.value}>
                  <FormControl>
                    <SelectTrigger>
                      <SelectValue placeholder="Selecione..." />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    {PRODUCT_CATEGORIES.map((cat) => (
                      <SelectItem key={cat} value={cat}>
                        {cat}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="subtitle"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-umber">Subtitle</FormLabel>
                <FormControl>
                  <Input variant="onLightBG" placeholder="Subtítulo opcional" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>

        {/* Descrição */}
        <FormField
          control={form.control}
          name="description"
          render={({ field }) => (
            <FormItem>
              <FormLabel className="text-umber">Descrição *</FormLabel>
              <FormControl>
                <textarea
                  {...field}
                  rows={4}
                  placeholder="Descrição do produto"
                  className="flex w-full rounded-md border border-umber bg-surface px-3 py-2 text-sm text-umber ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 resize-none"
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        {/* Ingredientes */}
        <FormField
          control={form.control}
          name="ingredients"
          render={({ field }) => (
            <FormItem>
              <FormLabel className="text-umber">Ingredientes</FormLabel>
              <FormControl>
                <textarea
                  {...field}
                  rows={3}
                  placeholder="Lista de ingredientes (opcional)"
                  className="flex w-full rounded-md border border-umber bg-surface px-3 py-2 text-sm text-umber ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 resize-none"
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        {/* Row: Volume + Fragrance */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FormField
            control={form.control}
            name="volume"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-umber">Volume</FormLabel>
                <FormControl>
                  <Input variant="onLightBG" placeholder="Ex: 30ml" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="fragrance"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-umber">Fragrance</FormLabel>
                <FormControl>
                  <Input variant="onLightBG" placeholder="Ex: Floral" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>

        {/* Ritual Guidance */}
        <FormField
          control={form.control}
          name="ritualGuidance"
          render={({ field }) => (
            <FormItem>
              <FormLabel className="text-umber">Ritual Guidance</FormLabel>
              <FormControl>
                <textarea
                  {...field}
                  rows={3}
                  placeholder="Orientações de uso / ritual (opcional)"
                  className="flex w-full rounded-md border border-umber bg-surface px-3 py-2 text-sm text-umber ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 resize-none"
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        {/* Envio e Fiscal */}
        <fieldset className="space-y-4 border-t border-umber/30 pt-5">
          <legend>
            <Typography
              as="span"
              variant="label"
              color="light-bg"
              className="text-sm font-medium text-umber normal-case tracking-normal"
            >
              Envio e Fiscal
            </Typography>
          </legend>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {physicalFiscalFields.map(({ name, label, placeholder }) => (
              <FormField
                key={name}
                control={form.control}
                name={name}
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-umber">{label}</FormLabel>
                    <FormControl>
                      <Input variant="onLightBG" placeholder={placeholder} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            ))}
          </div>
        </fieldset>

        <Button type="submit" disabled={isLoading} isLoading={isLoading}>
          {submitLabel}
        </Button>
      </form>
    </Form>
  );
}
