import {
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

/**
 * The ten descriptive fields mandatory from `product-content-completeness`
 * onward (design D1) — real, non-empty content for every one.
 */
const validDescriptive = {
  ingredients: 'Óleo essencial de lavanda, óleo de coco fracionado, essência de sândalo.',
  volume: '30ml',
  netWeight: '50g',
  ritualGuidance: 'Aplique algumas gotas nos pulsos antes de dormir.',
  aromaNotesJson: [
    { name: 'Lavanda', description: 'Calmante e relaxante.' },
    { name: 'Sândalo', description: 'Amadeirado e envolvente.' },
  ],
  ritualPrePhrase: 'Antes de aplicar,',
  ritualPhrase: 'respire fundo e sinta.',
  ritualComplementaryText: 'Que a intenção se manifeste.',
  precautions: 'Evite contato com os olhos. Mantenha fora do alcance de crianças.',
  compositionInci: 'Lavandula angustifolia oil, Cocos nucifera oil, Santalum album oil',
};

const validCreate = {
  name: 'Óleo da Estrela',
  categoryId: 'cat-oleo',
  description: 'Um óleo essencial para rituais noturnos.',
  ...validPhysicalFiscal,
  ...validDescriptive,
};

describe('productCreateSchema', () => {
  it('accepts the required fields without tarotCard and trims them', () => {
    const parsed = productCreateSchema.parse({
      ...validCreate,
      name: '  Óleo da Estrela  ',
    });
    expect(parsed).toMatchObject({
      name: 'Óleo da Estrela',
      categoryId: 'cat-oleo',
      description: 'Um óleo essencial para rituais noturnos.',
    });
    expect(parsed).not.toHaveProperty('tarotCard');
  });

  it.each(['name', 'categoryId', 'description'] as const)(
    'rejects a missing required field: %s',
    (field) => {
      const body: Record<string, unknown> = { ...validCreate };
      delete body[field];
      expect(productCreateSchema.safeParse(body).success).toBe(false);
    },
  );

  it.each(['name', 'description'] as const)(
    'rejects a blank / whitespace-only %s',
    (field) => {
      expect(productCreateSchema.safeParse({ ...validCreate, [field]: '   ' }).success).toBe(false);
    },
  );

  it('rejects text fields exceeding maximum length', () => {
    expect(productCreateSchema.safeParse({ ...validCreate, name: 'a'.repeat(121) }).success).toBe(false);
    expect(productCreateSchema.safeParse({ ...validCreate, subtitle: 'a'.repeat(161) }).success).toBe(false);
    expect(productCreateSchema.safeParse({ ...validCreate, description: 'a'.repeat(2001) }).success).toBe(false);
    expect(productCreateSchema.safeParse({ ...validCreate, ingredients: 'a'.repeat(1001) }).success).toBe(false);
    expect(productCreateSchema.safeParse({ ...validCreate, volume: 'a'.repeat(31) }).success).toBe(false);
    expect(productCreateSchema.safeParse({ ...validCreate, netWeight: 'a'.repeat(31) }).success).toBe(false);
    expect(productCreateSchema.safeParse({ ...validCreate, ritualGuidance: 'a'.repeat(1001) }).success).toBe(false);
    expect(productCreateSchema.safeParse({ ...validCreate, ritualPrePhrase: 'a'.repeat(201) }).success).toBe(false);
    expect(productCreateSchema.safeParse({ ...validCreate, ritualPhrase: 'a'.repeat(301) }).success).toBe(false);
    expect(productCreateSchema.safeParse({ ...validCreate, ritualComplementaryText: 'a'.repeat(501) }).success).toBe(false);
    expect(productCreateSchema.safeParse({ ...validCreate, precautions: 'a'.repeat(1001) }).success).toBe(false);
    expect(productCreateSchema.safeParse({ ...validCreate, compositionInci: 'a'.repeat(1001) }).success).toBe(false);
  });

  // Whether the id names a real, active `Category` is checked against the
  // database by the route (`assertActiveCategory`), not by this schema.
  it('rejects an empty or whitespace-only categoryId', () => {
    expect(productCreateSchema.safeParse({ ...validCreate, categoryId: '' }).success).toBe(false);
    expect(productCreateSchema.safeParse({ ...validCreate, categoryId: '   ' }).success).toBe(false);
  });

  it('no longer accepts the old free-text category field in place of categoryId', () => {
    const body: Record<string, unknown> = { ...validCreate, category: 'Óleo' };
    delete body.categoryId;
    expect(productCreateSchema.safeParse(body).success).toBe(false);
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

  it('accepts a categoryId change but rejects clearing it', () => {
    expect(productUpdateSchema.safeParse({ categoryId: 'cat-blend' }).success).toBe(true);
    expect(productUpdateSchema.safeParse({ categoryId: '' }).success).toBe(false);
    expect(productUpdateSchema.safeParse({ categoryId: null }).success).toBe(false);
  });

  it('rejects clearing a required field to an empty string', () => {
    expect(productUpdateSchema.safeParse({ name: '' }).success).toBe(false);
  });

  it('allows nulling an optional descriptive field', () => {
    const res = productUpdateSchema.safeParse({ subtitle: null });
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

const validFormDescriptive = {
  ingredients: 'Óleo essencial de lavanda, óleo de coco fracionado.',
  volume: '30ml',
  netWeight: '50g',
  ritualGuidance: 'Aplique algumas gotas nos pulsos antes de dormir.',
  aromaNotesJson: [{ name: 'Lavanda', description: 'Calmante e relaxante.' }],
  ritualPrePhrase: 'Antes de aplicar,',
  ritualPhrase: 'respire fundo e sinta.',
  ritualComplementaryText: 'Que a intenção se manifeste.',
  precautions: 'Evite contato com os olhos.',
  compositionInci: 'Lavandula angustifolia oil',
};

describe('productFormSchema — physical & fiscal group', () => {
  const validForm = {
    name: 'Óleo da Estrela',
    categoryId: 'cat-oleo',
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
    ...validFormDescriptive,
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

describe('productFormSchema — mandatory descriptive fields (product-content-completeness)', () => {
  const validForm = {
    name: 'Óleo da Estrela',
    categoryId: 'cat-oleo',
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
    ...validFormDescriptive,
  };

  const FORM_DESCRIPTIVE_TEXT_FIELDS = [
    'ingredients',
    'volume',
    'netWeight',
    'ritualGuidance',
    'ritualPrePhrase',
    'ritualPhrase',
    'ritualComplementaryText',
    'precautions',
    'compositionInci',
  ] as const;

  it.each(FORM_DESCRIPTIVE_TEXT_FIELDS)('rejects a blank %s', (field) => {
    expect(productFormSchema.safeParse({ ...validForm, [field]: '' }).success).toBe(false);
  });

  it('rejects an all-blank aroma-note row leaving zero real entries', () => {
    expect(
      productFormSchema.safeParse({
        ...validForm,
        aromaNotesJson: [{ name: '', description: '' }],
      }).success,
    ).toBe(false);
  });

  it('rejects an empty aromaNotesJson array', () => {
    expect(productFormSchema.safeParse({ ...validForm, aromaNotesJson: [] }).success).toBe(false);
  });

  it('rejects an aroma note with a blank name or description', () => {
    expect(
      productFormSchema.safeParse({
        ...validForm,
        aromaNotesJson: [{ name: '', description: 'Calmante.' }],
      }).success,
    ).toBe(false);
    expect(
      productFormSchema.safeParse({
        ...validForm,
        aromaNotesJson: [{ name: 'Lavanda', description: '' }],
      }).success,
    ).toBe(false);
  });
});

/** The nine required scalar/text descriptive fields (design D1) — `aromaNotesJson` is tested separately since it's an array. */
const DESCRIPTIVE_REQUIRED_TEXT_FIELDS = [
  'ingredients',
  'volume',
  'netWeight',
  'ritualGuidance',
  'ritualPrePhrase',
  'ritualPhrase',
  'ritualComplementaryText',
  'precautions',
  'compositionInci',
] as const;

describe('productCreateSchema — mandatory descriptive fields (product-content-completeness)', () => {
  it('accepts a create with all nine descriptive fields filled', () => {
    const parsed = productCreateSchema.parse(validCreate);
    expect(parsed.aromaNotesJson).toHaveLength(2);
    expect(parsed.ritualPrePhrase).toBe('Antes de aplicar,');
    expect(parsed.precautions).toContain('Evite contato');
    expect(parsed.compositionInci).toContain('Lavandula');
  });

  it.each(DESCRIPTIVE_REQUIRED_TEXT_FIELDS)('rejects a create omitting %s', (field) => {
    const body: Record<string, unknown> = { ...validCreate };
    delete body[field];
    expect(productCreateSchema.safeParse(body).success).toBe(false);
  });

  it.each(DESCRIPTIVE_REQUIRED_TEXT_FIELDS)('rejects a blank / whitespace-only %s', (field) => {
    expect(productCreateSchema.safeParse({ ...validCreate, [field]: '   ' }).success).toBe(false);
  });

  it('rejects a create omitting aromaNotesJson', () => {
    const body: Record<string, unknown> = { ...validCreate };
    delete body.aromaNotesJson;
    expect(productCreateSchema.safeParse(body).success).toBe(false);
  });

  it('rejects an empty aromaNotesJson array', () => {
    expect(productCreateSchema.safeParse({ ...validCreate, aromaNotesJson: [] }).success).toBe(false);
  });

  it('rejects an aroma note missing name or description', () => {
    expect(
      productCreateSchema.safeParse({ ...validCreate, aromaNotesJson: [{ name: 'Lavanda' }] }).success,
    ).toBe(false);
    expect(
      productCreateSchema.safeParse({
        ...validCreate,
        aromaNotesJson: [{ description: 'Calmante.' }],
      }).success,
    ).toBe(false);
  });
});

describe('productUpdateSchema — mandatory descriptive fields (product-content-completeness)', () => {
  it.each(DESCRIPTIVE_REQUIRED_TEXT_FIELDS)('refuses to clear %s to null', (field) => {
    expect(productUpdateSchema.safeParse({ [field]: null }).success).toBe(false);
  });

  it.each(DESCRIPTIVE_REQUIRED_TEXT_FIELDS)('refuses to clear %s to an empty string', (field) => {
    expect(productUpdateSchema.safeParse({ [field]: '' }).success).toBe(false);
  });

  it('refuses to clear aromaNotesJson to null', () => {
    expect(productUpdateSchema.safeParse({ aromaNotesJson: null }).success).toBe(false);
  });

  it('refuses to clear aromaNotesJson to an empty array', () => {
    expect(productUpdateSchema.safeParse({ aromaNotesJson: [] }).success).toBe(false);
  });

  it.each(DESCRIPTIVE_REQUIRED_TEXT_FIELDS)('accepts setting %s on its own', (field) => {
    expect(productUpdateSchema.safeParse({ [field]: 'texto' }).success).toBe(true);
  });

  it('accepts setting aromaNotesJson on its own', () => {
    const res = productUpdateSchema.safeParse({
      aromaNotesJson: [{ name: 'Lavanda', description: 'Calmante.' }],
    });
    expect(res.success).toBe(true);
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
