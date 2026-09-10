import {
  PRODUCT_CATEGORIES,
  productCreateSchema,
  productUpdateSchema,
  productFormSchema,
} from './product.schema';

/** Physical + fiscal group required on every product from now on. */
const validPhysicalFiscal = {
  weightGrams: 150,
  heightMm: 110,
  widthMm: 60,
  lengthMm: 60,
  ncm: '33030010',
  cfop: '5102',
  originCode: 0,
  unidadeComercial: 'UN',
};

const validCreate = {
  name: 'Óleo da Estrela',
  category: 'Óleo',
  tarotCard: 'A Estrela',
  description: 'Um óleo essencial para rituais noturnos.',
  ...validPhysicalFiscal,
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

const PHYSICAL_FISCAL_FIELDS = [
  'weightGrams',
  'heightMm',
  'widthMm',
  'lengthMm',
  'ncm',
  'cfop',
  'originCode',
  'unidadeComercial',
] as const;

describe('productCreateSchema — physical & fiscal group', () => {
  it('accepts a fully-specified physical/fiscal payload and coerces numbers', () => {
    const parsed = productCreateSchema.parse({
      ...validCreate,
      weightGrams: '150',
      originCode: '0',
    });
    expect(parsed).toMatchObject({ ...validPhysicalFiscal });
  });

  it.each(PHYSICAL_FISCAL_FIELDS)('rejects a missing %s', (field) => {
    const body: Record<string, unknown> = { ...validCreate };
    delete body[field];
    expect(productCreateSchema.safeParse(body).success).toBe(false);
  });

  it.each(['weightGrams', 'heightMm', 'widthMm', 'lengthMm'] as const)(
    'rejects a zero or negative %s',
    (field) => {
      expect(productCreateSchema.safeParse({ ...validCreate, [field]: 0 }).success).toBe(false);
      expect(productCreateSchema.safeParse({ ...validCreate, [field]: -5 }).success).toBe(false);
    },
  );

  it.each(['weightGrams', 'heightMm'] as const)('rejects a non-integer %s', (field) => {
    expect(productCreateSchema.safeParse({ ...validCreate, [field]: 12.5 }).success).toBe(false);
  });

  it.each(['1234567', '123456789', '3303001a', ''])('rejects a malformed ncm %p', (ncm) => {
    expect(productCreateSchema.safeParse({ ...validCreate, ncm }).success).toBe(false);
  });

  it.each(['510', '51022', 'abcd', ''])('rejects a malformed cfop %p', (cfop) => {
    expect(productCreateSchema.safeParse({ ...validCreate, cfop }).success).toBe(false);
  });

  it.each([-1, 9, 12])('rejects an originCode outside 0–8: %p', (originCode) => {
    expect(productCreateSchema.safeParse({ ...validCreate, originCode }).success).toBe(false);
  });

  it.each([0, 8])('accepts the boundary originCode %p', (originCode) => {
    expect(productCreateSchema.safeParse({ ...validCreate, originCode }).success).toBe(true);
  });

  it('rejects an empty or over-long unidadeComercial', () => {
    expect(productCreateSchema.safeParse({ ...validCreate, unidadeComercial: '' }).success).toBe(false);
    expect(productCreateSchema.safeParse({ ...validCreate, unidadeComercial: 'CAIXAS!' }).success).toBe(false);
  });
});

describe('productFormSchema — physical & fiscal group', () => {
  const validForm = {
    name: 'Óleo da Estrela',
    category: 'Óleo',
    tarotCard: 'A Estrela',
    description: 'Um óleo essencial.',
    weightGrams: '150',
    heightMm: '110',
    widthMm: '60',
    lengthMm: '60',
    ncm: '33030010',
    cfop: '5102',
    originCode: '0',
    unidadeComercial: 'UN',
  };

  it('accepts a valid form payload', () => {
    expect(productFormSchema.safeParse(validForm).success).toBe(true);
  });

  it.each(PHYSICAL_FISCAL_FIELDS)('requires %s to be present and non-empty', (field) => {
    expect(productFormSchema.safeParse({ ...validForm, [field]: '' }).success).toBe(false);
  });

  it.each(['weightGrams', 'heightMm', 'widthMm', 'lengthMm'] as const)(
    'rejects a non-positive-integer %s',
    (field) => {
      expect(productFormSchema.safeParse({ ...validForm, [field]: '0' }).success).toBe(false);
      expect(productFormSchema.safeParse({ ...validForm, [field]: '-2' }).success).toBe(false);
      expect(productFormSchema.safeParse({ ...validForm, [field]: '3.5' }).success).toBe(false);
    },
  );

  it('validates ncm as 8 digits and cfop as 4 digits', () => {
    expect(productFormSchema.safeParse({ ...validForm, ncm: '123' }).success).toBe(false);
    expect(productFormSchema.safeParse({ ...validForm, cfop: '51022' }).success).toBe(false);
  });

  it('validates originCode as a single digit 0–8', () => {
    expect(productFormSchema.safeParse({ ...validForm, originCode: '9' }).success).toBe(false);
    expect(productFormSchema.safeParse({ ...validForm, originCode: '8' }).success).toBe(true);
  });
});

describe('productUpdateSchema — physical & fiscal group', () => {
  it('accepts a single physical/fiscal field on its own', () => {
    expect(productUpdateSchema.safeParse({ weightGrams: 200 }).success).toBe(true);
    expect(productUpdateSchema.safeParse({ ncm: '33049900' }).success).toBe(true);
  });

  it('still validates a present physical/fiscal field by the create rules', () => {
    expect(productUpdateSchema.safeParse({ weightGrams: 0 }).success).toBe(false);
    expect(productUpdateSchema.safeParse({ ncm: 'nope' }).success).toBe(false);
    expect(productUpdateSchema.safeParse({ originCode: 12 }).success).toBe(false);
  });

  it.each(PHYSICAL_FISCAL_FIELDS)('refuses to clear %s to null', (field) => {
    expect(productUpdateSchema.safeParse({ [field]: null }).success).toBe(false);
  });
});
