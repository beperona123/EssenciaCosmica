import { z } from 'zod';

export const ConsentCategoriesSchema = z.object({
  analytics: z.boolean(),
});

export type ConsentCategories = z.infer<typeof ConsentCategoriesSchema>;
