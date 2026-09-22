'use client';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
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
import { categoryFormSchema, type CategoryFormValues } from '@/features/admin/schemas/category.schema';

interface CategoryFormProps {
  initialData?: Partial<CategoryFormValues>;
  onSubmit: (data: CategoryFormValues) => void;
  onCancel: () => void;
  isLoading?: boolean;
}

/** Name + display order. Activation is toggled from the list, not here. */
export function CategoryForm({ initialData, onSubmit, onCancel, isLoading = false }: CategoryFormProps) {
  const form = useForm<z.input<typeof categoryFormSchema>, unknown, CategoryFormValues>({
    resolver: zodResolver(categoryFormSchema),
    defaultValues: {
      name: initialData?.name ?? '',
      sortOrder: initialData?.sortOrder ?? 0,
    },
  });

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5 text-left">
        <FormField
          control={form.control}
          name="name"
          render={({ field }) => (
            <FormItem>
              <FormLabel className="text-umber">Nome *</FormLabel>
              <FormControl>
                <Input placeholder="Ex: Óleos essenciais" {...field} className="text-umber border-umber" />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="sortOrder"
          render={({ field }) => (
            <FormItem>
              <FormLabel className="text-umber">Ordem de exibição</FormLabel>
              <FormControl>
                <Input type="number" {...field} value={field.value as string | number} className="text-umber border-umber" />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <div className="flex gap-3 justify-end">
          <Button type="button" variant="outline" className="border-umber text-umber" onClick={onCancel} disabled={isLoading}>
            Cancelar
          </Button>
          <Button type="submit" disabled={isLoading} isLoading={isLoading}>
            Salvar Categoria
          </Button>
        </div>
      </form>
    </Form>
  );
}
