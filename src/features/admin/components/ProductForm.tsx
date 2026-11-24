'use client';
import { useForm, useFieldArray } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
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
import { Typography } from '@/reusable/ui/typography';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/reusable/ui/select';
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
} from '@/reusable/ui/popover';
import {
  productFormSchema,
  type ProductFormValues,
} from '@/features/admin/schemas/product.schema';

export { productFormSchema, type ProductFormValues };

export const ORIGIN_OPTIONS = [
  { value: '0', label: '0 - Nacional' },
  { value: '1', label: '1 - Estrangeira (Importação direta)' },
  { value: '2', label: '2 - Estrangeira (Adquirida no mercado interno)' },
  { value: '3', label: '3 - Nacional (Importação > 40% e <= 70%)' },
  { value: '4', label: '4 - Nacional (Processos produtivos básicos)' },
  { value: '5', label: '5 - Nacional (Importação <= 40%)' },
  { value: '6', label: '6 - Estrangeira (Importação direta sem similar)' },
  { value: '7', label: '7 - Estrangeira (Mercado interno sem similar)' },
  { value: '8', label: '8 - Nacional (Importação > 70%)' },
];

function HelpTooltip({ title, content, label }: { title: string; content: string; label: string }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={label}
          className="ml-1 inline-flex min-h-11 min-w-11 items-center justify-center rounded-full text-umber hover:bg-umber/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Typography as="span" variant="body" color="light-bg" className="flex h-5 w-5 items-center justify-center rounded-full border border-umber/75 text-sm font-semibold leading-none text-umber">
            ?
          </Typography>
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-64 p-3 bg-surface text-umber border-umber text-xs space-y-1">
        <Typography variant="label" className="font-semibold block">{title}</Typography>
        <Typography variant="body" className="text-xs">{content}</Typography>
      </PopoverContent>
    </Popover>
  );
}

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
      subtitle: initialData?.subtitle ?? '',
      description: initialData?.description ?? '',
      ingredients: initialData?.ingredients ?? '',
      volume: initialData?.volume ?? '',
      netWeight: initialData?.netWeight ?? '',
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

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-5 max-w-2xl">

        {/* Nome */}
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

        {/* Row: Volume + Net weight */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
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
            {/* Peso */}
            <FormField
              control={form.control}
              name="weightGrams"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-umber">Peso total da embalagem do produto (g) *</FormLabel>
                  <div className="relative flex items-center">
                    <FormControl>
                      <Input
                        variant="onLightBG"
                        inputMode="numeric"
                        maxLength={7}
                        placeholder="Ex: 150"
                        {...field}
                        onChange={(e) => field.onChange(e.target.value.replace(/\D/g, ''))}
                        className="pr-8"
                      />
                    </FormControl>
                    <Typography as="span" variant="body" color="light-bg" className="absolute right-3 text-sm lg:text-sm font-normal text-umber/75 pointer-events-none select-none">g</Typography>
                  </div>
                  <FormMessage />
                </FormItem>
              )}
            />

            {/* Altura */}
            <FormField
              control={form.control}
              name="heightMm"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-umber">Altura (mm) *</FormLabel>
                  <div className="relative flex items-center">
                    <FormControl>
                      <Input
                        variant="onLightBG"
                        inputMode="numeric"
                        maxLength={5}
                        placeholder="Ex: 110"
                        {...field}
                        onChange={(e) => field.onChange(e.target.value.replace(/\D/g, ''))}
                        className="pr-10"
                      />
                    </FormControl>
                    <Typography as="span" variant="body" color="light-bg" className="absolute right-3 text-sm lg:text-sm font-normal text-umber/75 pointer-events-none select-none">mm</Typography>
                  </div>
                  <FormMessage />
                </FormItem>
              )}
            />

            {/* Largura */}
            <FormField
              control={form.control}
              name="widthMm"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-umber">Largura (mm) *</FormLabel>
                  <div className="relative flex items-center">
                    <FormControl>
                      <Input
                        variant="onLightBG"
                        inputMode="numeric"
                        maxLength={5}
                        placeholder="Ex: 60"
                        {...field}
                        onChange={(e) => field.onChange(e.target.value.replace(/\D/g, ''))}
                        className="pr-10"
                      />
                    </FormControl>
                    <Typography as="span" variant="body" color="light-bg" className="absolute right-3 text-sm lg:text-sm font-normal text-umber/75 pointer-events-none select-none">mm</Typography>
                  </div>
                  <FormMessage />
                </FormItem>
              )}
            />

            {/* Comprimento */}
            <FormField
              control={form.control}
              name="lengthMm"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-umber">Comprimento (mm) *</FormLabel>
                  <div className="relative flex items-center">
                    <FormControl>
                      <Input
                        variant="onLightBG"
                        inputMode="numeric"
                        maxLength={5}
                        placeholder="Ex: 60"
                        {...field}
                        onChange={(e) => field.onChange(e.target.value.replace(/\D/g, ''))}
                        className="pr-10"
                      />
                    </FormControl>
                    <Typography as="span" variant="body" color="light-bg" className="absolute right-3 text-sm lg:text-sm font-normal text-umber/75 pointer-events-none select-none">mm</Typography>
                  </div>
                  <FormMessage />
                </FormItem>
              )}
            />

            {/* NCM */}
            <FormField
              control={form.control}
              name="ncm"
              render={({ field }) => (
                <FormItem>
                  <div className="flex items-center">
                    <FormLabel className="text-umber">NCM *</FormLabel>
                    <HelpTooltip
                      label="Ajuda NCM"
                      title="NCM (8 dígitos)"
                      content="Nomenclatura Comum do Mercosul. Código numérico de 8 dígitos para classificação fiscal."
                    />
                  </div>
                  <FormControl>
                    <Input
                      variant="onLightBG"
                      inputMode="numeric"
                      maxLength={8}
                      placeholder="8 dígitos"
                      {...field}
                      onChange={(e) => field.onChange(e.target.value.replace(/\D/g, ''))}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {/* CFOP */}
            <FormField
              control={form.control}
              name="cfop"
              render={({ field }) => (
                <FormItem>
                  <div className="flex items-center">
                    <FormLabel className="text-umber">CFOP *</FormLabel>
                    <HelpTooltip
                      label="Ajuda CFOP"
                      title="CFOP (4 dígitos)"
                      content="Código Fiscal de Operações e Prestações (ex: 5102 para venda dentro do estado)."
                    />
                  </div>
                  <FormControl>
                    <Input
                      variant="onLightBG"
                      inputMode="numeric"
                      maxLength={4}
                      placeholder="4 dígitos (venda no estado)"
                      {...field}
                      onChange={(e) => field.onChange(e.target.value.replace(/\D/g, ''))}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {/* Origem (ICMS) */}
            <FormField
              control={form.control}
              name="originCode"
              render={({ field }) => (
                <FormItem>
                  <div className="flex items-center">
                    <FormLabel className="text-umber">Origem (ICMS) *</FormLabel>
                    <HelpTooltip
                      label="Ajuda Origem"
                      title="Origem da mercadoria"
                      content="Origem da mercadoria conforme a tabela nacional de ICMS (código 0 a 8)."
                    />
                  </div>
                  <Select onValueChange={field.onChange} value={field.value} defaultValue={field.value}>
                    <FormControl>
                      <SelectTrigger className="text-umber border-umber" aria-label="Origem (ICMS) *">
                        <SelectValue placeholder="Selecione a origem..." />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {ORIGIN_OPTIONS.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />

            {/* Unidade comercial */}
            <FormField
              control={form.control}
              name="unidadeComercial"
              render={({ field }) => (
                <FormItem>
                  <div className="flex items-center">
                    <FormLabel className="text-umber">Unidade comercial *</FormLabel>
                    <HelpTooltip
                      label="Ajuda Unidade comercial"
                      title="Unidade comercial"
                      content="Unidade de medida para tributação e nota fiscal (ex: UN, CX, ML, G)."
                    />
                  </div>
                  <FormControl>
                    <Input
                      variant="onLightBG"
                      maxLength={6}
                      placeholder="Ex: UN"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>
        </fieldset>

        <AdminFormActions>
          <Button type="submit" disabled={isLoading || form.formState.isSubmitting} isLoading={isLoading}>
            {submitLabel}
          </Button>
        </AdminFormActions>
      </form>
    </Form>
  );
}
