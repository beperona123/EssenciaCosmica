import {
  PRODUCT_CATEGORIES,
  productCreateSchema,
  productUpdateSchema,
} from './product.schema';

const validCreate = {
  name: 'Óleo da Estrela',
  category: 'Óleo',
  tarotCard: 'A Estrela',
  description: 'Um óleo essencial para rituais noturnos.',
};

describe('productCreateSchema', () => {
  it('accepts the four required fields and trims them', () => {
    const parsed = productCreateSchema.parse({
      ...validCreate,
      name: '  Óleo da Estrela  ',
    });
    expect(parsed).toMatchObject({
      name: 'Óleo da Estrela',
      category: 'Óleo',
      tarotCard: 'A Estrela',
      description: 'Um óleo essencial para rituais noturnos.',
    });
  });

  it.each(['name', 'category', 'tarotCard', 'description'] as const)(
    'rejects a missing required field: %s',
    (field) => {
      const body: Record<string, unknown> = { ...validCreate };
      delete body[field];
      expect(productCreateSchema.safeParse(body).success).toBe(false);
    },
  );

  it.each(['name', 'tarotCard', 'description'] as const)(
    'rejects a blank / whitespace-only %s',
    (field) => {
      expect(productCreateSchema.safeParse({ ...validCreate, [field]: '   ' }).success).toBe(false);
    },
  );

  it('rejects a category outside the fixed list', () => {
    const res = productCreateSchema.safeParse({ ...validCreate, category: 'Perfume' });
    expect(res.success).toBe(false);
  });

  it.each(PRODUCT_CATEGORIES)('accepts the fixed category %s', (category) => {
    expect(productCreateSchema.safeParse({ ...validCreate, category }).success).toBe(true);
  });

  it('does not accept price or stock (they are batch-owned)', () => {
    const parsed = productCreateSchema.parse({ ...validCreate, price: 99, stock: 5 });
    expect(parsed).not.toHaveProperty('price');
    expect(parsed).not.toHaveProperty('stock');
  });

  it('keeps optional descriptive fields optional', () => {
    const parsed = productCreateSchema.parse({ ...validCreate, subtitle: 'Brilho lunar' });
    expect(parsed.subtitle).toBe('Brilho lunar');
    expect(productCreateSchema.parse(validCreate).subtitle).toBeUndefined();
  });
});

describe('productUpdateSchema', () => {
  it('accepts an empty object (nothing to change)', () => {
    expect(productUpdateSchema.safeParse({}).success).toBe(true);
  });

  it('accepts a single-field partial update', () => {
    const res = productUpdateSchema.safeParse({ name: 'Novo nome' });
    expect(res.success).toBe(true);
  });

  it('still enforces the category enum when category is present', () => {
    expect(productUpdateSchema.safeParse({ category: 'Óleo' }).success).toBe(true);
    expect(productUpdateSchema.safeParse({ category: 'Xampu' }).success).toBe(false);
  });

  it('rejects clearing a required field to an empty string', () => {
    expect(productUpdateSchema.safeParse({ name: '' }).success).toBe(false);
  });

  it('allows nulling an optional descriptive field', () => {
    const res = productUpdateSchema.safeParse({ subtitle: null, ingredients: null });
    expect(res.success).toBe(true);
  });
});
