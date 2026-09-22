'use client';
import { useForm, useFieldArray } from 'react-hook-form';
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
  productFormSchema,
  type ProductFormValues,
} from '@/features/admin/schemas/product.schema';

export { productFormSchema, type ProductFormValues };

/** A category the operator may assign — the active ones, fetched by `ActiveCategoryGuard`. */
export interface CategoryOption {
  id: string;
  name: string;
}

interface ProductFormProps {
  categories: CategoryOption[];
  initialData?: Partial<ProductFormValues>;
  onSubmit: (data: ProductFormValues) => void;
  isLoading?: boolean;
  submitLabel?: string;
}

export function ProductForm({
  categories,
  initialData,
  onSubmit,
  isLoading = false,
  submitLabel = 'Salvar',
}: ProductFormProps) {
  const form = useForm<ProductFormValues>({
    resolver: zodResolver(productFormSchema),
    defaultValues: {
      name: initialData?.name ?? '',
      categoryId: initialData?.categoryId ?? '',
      tarotCard: initialData?.tarotCard ?? '',
      subtitle: initialData?.subtitle ?? '',
      description: initialData?.description ?? '',
      ingredients: initialData?.ingredients ?? '',
      volume: initialData?.volume ?? '',
      netWeight: initialData?.netWeight ?? '',
      fragrance: initialData?.fragrance ?? '',
      ritualGuidance: initialData?.ritualGuidance ?? '',
      aromaNotesJson: initialData?.aromaNotesJson?.length ? initialData.aromaNotesJson : [{ name: '', description: '' }],
      ritualPrePhrase: initialData?.ritualPrePhrase ?? '',
      ritualPhrase: initialData?.ritualPhrase ?? '',
      ritualComplementaryText: initialData?.ritualComplementaryText ?? '',
      precautions: initialData?.precautions ?? '',
      compositionInci: initialData?.compositionInci ?? '',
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

  const aromaNotes = useFieldArray({ control: form.control, name: 'aromaNotesJson' });

  const handleSubmit = (data: ProductFormValues) => {
    const cleanedAromaNotes = (data.aromaNotesJson ?? []).filter(
      (note) => note.name.trim() !== '' || note.description.trim() !== '',
    );
    onSubmit({ ...data, aromaNotesJson: cleanedAromaNotes });
  };

  const physicalFiscalFields: Array<{
    name: 'weightGrams' | 'heightMm' | 'widthMm' | 'lengthMm' | 'ncm' | 'cfop' | 'originCode' | 'unidadeComercial';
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
      <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-5 max-w-2xl">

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
            name="categoryId"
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
                    {categories.map((category) => (
                      <SelectItem key={category.id} value={category.id}>
                        {category.name}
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

        {/* Composição (PT) — was "Ingredientes"; this is the storefront's Portuguese composition text */}
        <FormField
          control={form.control}
          name="ingredients"
          render={({ field }) => (
            <FormItem>
              <FormLabel className="text-umber">Composição (PT) *</FormLabel>
              <FormControl>
                <textarea
                  {...field}
                  rows={3}
                  placeholder="Composição em português"
                  className="flex w-full rounded-md border border-umber bg-surface px-3 py-2 text-sm text-umber ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 resize-none"
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        {/* Composição (INCI) */}
        <FormField
          control={form.control}
          name="compositionInci"
          render={({ field }) => (
            <FormItem>
              <FormLabel className="text-umber">Composição (INCI) *</FormLabel>
              <FormControl>
                <textarea
                  {...field}
                  rows={3}
                  placeholder="Lista INCI dos ingredientes"
                  className="flex w-full rounded-md border border-umber bg-surface px-3 py-2 text-sm text-umber ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 resize-none"
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        {/* Precauções */}
        <FormField
          control={form.control}
          name="precautions"
          render={({ field }) => (
            <FormItem>
              <FormLabel className="text-umber">Precauções *</FormLabel>
              <FormControl>
                <textarea
                  {...field}
                  rows={3}
                  placeholder="Precauções de uso"
                  className="flex w-full rounded-md border border-umber bg-surface px-3 py-2 text-sm text-umber ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 resize-none"
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        {/* Notas de aroma — repeatable name+description rows */}
        <fieldset className="space-y-3 border-t border-umber/30 pt-5">
          <legend>
            <Typography
              as="span"
              variant="label"
              color="light-bg"
              className="text-sm font-medium text-umber normal-case tracking-normal"
            >
              Notas de aroma *
            </Typography>
          </legend>
          {aromaNotes.fields.map((row, index) => (
            <div key={row.id} className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
              <FormField
                control={form.control}
                name={`aromaNotesJson.${index}.name`}
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-umber">{`Nome da nota ${index + 1}`}</FormLabel>
                    <FormControl>
                      <Input variant="onLightBG" placeholder="Ex: Lavanda" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <div className="flex gap-2 items-start">
                <FormField
                  control={form.control}
                  name={`aromaNotesJson.${index}.description`}
                  render={({ field }) => (
                    <FormItem className="flex-1">
                      <FormLabel className="text-umber">{`Descrição da nota ${index + 1}`}</FormLabel>
                      <FormControl>
                        <Input variant="onLightBG" placeholder="Ex: Calmante e relaxante" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                {aromaNotes.fields.length > 1 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="mt-6 text-umber border-umber"
                    onClick={() => aromaNotes.remove(index)}
                  >
                    Remover
                  </Button>
                )}
              </div>
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="text-umber border-umber"
            onClick={() => aromaNotes.append({ name: '', description: '' })}
          >
            + Adicionar nota
          </Button>
        </fieldset>

        {/* Ritual — três partes da afirmação */}
        <fieldset className="space-y-4 border-t border-umber/30 pt-5">
          <legend>
            <Typography
              as="span"
              variant="label"
              color="light-bg"
              className="text-sm font-medium text-umber normal-case tracking-normal"
            >
              Ritual (afirmação)
            </Typography>
          </legend>
          <FormField
            control={form.control}
            name="ritualPrePhrase"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-umber">Ritual — antes da frase *</FormLabel>
                <FormControl>
                  <Input variant="onLightBG" placeholder="Ex: Antes de aplicar," {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="ritualPhrase"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-umber">Ritual — frase *</FormLabel>
                <FormControl>
                  <Input variant="onLightBG" placeholder="Ex: respire fundo e sinta." {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="ritualComplementaryText"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-umber">Ritual — complemento *</FormLabel>
                <FormControl>
                  <Input variant="onLightBG" placeholder="Ex: Que a intenção se manifeste." {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </fieldset>

        {/* Row: Volume + Net weight + Fragrance */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <FormField
            control={form.control}
            name="volume"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-umber">Volume *</FormLabel>
                <FormControl>
                  <Input variant="onLightBG" placeholder="Ex: 30ml" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="netWeight"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-umber">Peso líquido *</FormLabel>
                <FormControl>
                  <Input variant="onLightBG" placeholder="Ex: 50g" {...field} />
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

        {/* Modo de uso — was "Ritual Guidance"; this is the storefront's usage/how-to-apply copy */}
        <FormField
          control={form.control}
          name="ritualGuidance"
          render={({ field }) => (
            <FormItem>
              <FormLabel className="text-umber">Modo de uso *</FormLabel>
              <FormControl>
                <textarea
                  {...field}
                  rows={3}
                  placeholder="Como aplicar o produto"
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
