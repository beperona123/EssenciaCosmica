import { ConsentCategoriesSchema } from './consent.schema';

describe('ConsentCategoriesSchema', () => {
  it('validates correct categories', () => {
    const result = ConsentCategoriesSchema.safeParse({ analytics: true });
    expect(result.success).toBe(true);
  });

  it('fails on missing analytics field', () => {
    const result = ConsentCategoriesSchema.safeParse({});
    expect(result.success).toBe(false);
  });
});
