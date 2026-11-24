const mockHasSellable = jest.fn().mockResolvedValue(true);
jest.mock('@/services/products/sellability.service', () => ({
  hasSellableProductWithCompleteData: () => mockHasSellable(),
}));

import { ConflictError, InfrastructureError } from '@/lib/errors';

const mockFirst = jest.fn();
const mockCreate = jest.fn();
const mockUpdate = jest.fn();
const mockWhere = jest.fn(() => ({ update: mockUpdate }));
const mockProductFirst = jest.fn();
const mockCategoryWhere = jest.fn();
const mockCategoryFirst = jest.fn();
const mockPackagingWhere = jest.fn();
const mockPackagingFirst = jest.fn();

jest.mock('@/prisma/db', () => ({
  db: {
    orm: {
      public: {
        StoreConfig: {
          first: mockFirst,
          create: mockCreate,
          where: mockWhere,
        },
        Product: {
          first: mockProductFirst,
        },
        Category: {
          where: mockCategoryWhere,
        },
        PackagingOption: {
          where: mockPackagingWhere,
        },
      },
    },
  },
}));

import {
  get,
  getFresh,
  getStored,
  update,
  assertConfigured,
  getLaunchReadiness,
  launchStore,
  isStoreLaunched,
  __CACHE_TTL_MS,
  PLACEHOLDER_SUPERFRETE_PLATFORM_NAME,
  PLACEHOLDER_SUPERFRETE_CONTACT_EMAIL,
} from './store-config.service';

const defaultsRow = () => ({
  id: 'store',
  singleton: true,
  cnpj: '',
  razaoSocial: '',
  nomeFantasia: null,
  inscricaoEstadual: '',
  regimeTributario: 1,
  logradouro: '',
  numero: '',
  complemento: null,
  bairro: '',
  municipio: '',
  municipioIbge: null,
  cep: '',
  uf: '',
  nfeSerie: 1,
  superFreteFromCep: '',
  superFretePlatformName: '',
  superFreteContactEmail: '',
  defaultServiceIds: '',
  whatsappUrl: null,
  instagramUrl: null,
  tiktokUrl: null,
  contactEmail: null,
  insuranceDefaultEnabled: false,
  packingFillFactor: '1.30',
  packingMaxBoxes: 3,
  walletLowBalanceThreshold: null,
  concurrentLabelCap: 5,
  isLaunched: false,
  launchedAt: null,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
});

// The service caches the config in-process for `__CACHE_TTL_MS`. Fake timers
// let each test start from a guaranteed-cold cache (the clock jumps well
// past the previous test's TTL window) without reloading the module — a
// module reload would also reload `@/lib/errors`, breaking `instanceof`
// checks against the top-level `InfrastructureError` import.
let clock = new Date('2026-01-01T00:00:00.000Z').getTime();

beforeAll(() => {
  jest.useFakeTimers();
});

afterAll(() => {
  jest.useRealTimers();
});

/** Every env fallback variable (store-config "Blank configuration fields fall back to environment values"). */
const FALLBACK_VARS = [
  'STORE_CNPJ', 'STORE_RAZAO_SOCIAL', 'STORE_NOME_FANTASIA', 'STORE_INSCRICAO_ESTADUAL', 'STORE_LOGRADOURO',
  'STORE_NUMERO', 'STORE_COMPLEMENTO', 'STORE_BAIRRO', 'STORE_MUNICIPIO', 'STORE_MUNICIPIO_IBGE', 'STORE_CEP',
  'STORE_UF', 'SUPERFRETE_FROM_CEP', 'SUPERFRETE_PLATFORM_NAME', 'SUPERFRETE_CONTACT_EMAIL',
];
const ORIGINAL_ENV = { ...process.env };

afterAll(() => {
  process.env = ORIGINAL_ENV;
});

beforeEach(() => {
  for (const name of FALLBACK_VARS) delete process.env[name];
  process.env.DATABASE_URL = ORIGINAL_ENV.DATABASE_URL ?? 'postgresql://test';
  process.env.APP_ENV = ORIGINAL_ENV.APP_ENV ?? 'test';
  mockFirst.mockReset();
  mockCreate.mockReset();
  mockUpdate.mockReset();
  mockWhere.mockClear();
  mockProductFirst.mockReset();
  mockCategoryFirst.mockReset();
  mockPackagingFirst.mockReset();
  mockCategoryWhere.mockReset().mockReturnValue({ first: mockCategoryFirst });
  mockPackagingWhere.mockReset().mockReturnValue({ first: mockPackagingFirst });
  clock += __CACHE_TTL_MS * 10;
  jest.setSystemTime(clock);
});

describe('StoreConfigService', () => {
  describe('get', () => {
    it('seeds and returns the defaults row when none exists', async () => {
      mockFirst.mockResolvedValueOnce(null);
      mockCreate.mockResolvedValueOnce(defaultsRow());

      const config = await get();

      expect(mockFirst).toHaveBeenCalledWith({ id: 'store' });
      expect(mockCreate).toHaveBeenCalledTimes(1);
      expect(config.cnpj).toBe('');
      expect(mockCreate.mock.calls[0][0]).toEqual(
        expect.objectContaining({
          superFretePlatformName: PLACEHOLDER_SUPERFRETE_PLATFORM_NAME,
          superFreteContactEmail: PLACEHOLDER_SUPERFRETE_CONTACT_EMAIL,
          defaultServiceIds: '1,2',
        }),
      );
    });

    it('seeds social and contact fields as null by default', async () => {
      mockFirst.mockResolvedValueOnce(null);
      mockCreate.mockResolvedValueOnce(defaultsRow());

      const config = await get();

      expect(config.whatsappUrl).toBeNull();
      expect(config.instagramUrl).toBeNull();
      expect(config.tiktokUrl).toBeNull();
      expect(config.contactEmail).toBeNull();
    });

    it('returns the existing row without seeding when one is present', async () => {
      mockFirst.mockResolvedValueOnce({ ...defaultsRow(), cnpj: '12.345.678/0001-90' });

      const config = await get();

      expect(mockCreate).not.toHaveBeenCalled();
      expect(config.cnpj).toBe('12.345.678/0001-90');
    });

    it('caches within the TTL — a second call does not hit the DB again', async () => {
      mockFirst.mockResolvedValueOnce(defaultsRow());

      await get();
      await get();

      expect(mockFirst).toHaveBeenCalledTimes(1);
    });

    it('re-reads the DB once the cache expires', async () => {
      mockFirst.mockResolvedValue(defaultsRow());

      await get();
      jest.advanceTimersByTime(__CACHE_TTL_MS + 1);
      await get();

      expect(mockFirst).toHaveBeenCalledTimes(2);
    });
  });

  describe('getFresh', () => {
    it('always reads the DB, ignoring a still-valid cache entry', async () => {
      mockFirst.mockResolvedValue(defaultsRow());

      await get();
      await getFresh();
      await getFresh();

      expect(mockFirst).toHaveBeenCalledTimes(3);
    });

    it('seeds the singleton on first run, same as get()', async () => {
      mockFirst.mockResolvedValueOnce(null);
      mockCreate.mockResolvedValueOnce(defaultsRow());

      const config = await getFresh();

      expect(mockCreate).toHaveBeenCalledTimes(1);
      expect(config.cnpj).toBe('');
    });

    it('falls back to a re-read when the seed insert races another writer', async () => {
      mockFirst.mockResolvedValueOnce(null);
      mockCreate.mockRejectedValueOnce(new Error('duplicate key value violates unique constraint'));
      mockFirst.mockResolvedValueOnce(defaultsRow());

      const config = await get();

      expect(config.id).toBe('store');
      expect(mockFirst).toHaveBeenCalledTimes(2);
    });
  });

  describe('update', () => {
    it('writes only the given fields and busts the cache', async () => {
      mockFirst.mockResolvedValueOnce(defaultsRow()); // initial get()
      mockFirst.mockResolvedValueOnce(defaultsRow()); // update()'s own first-run guard
      mockUpdate.mockResolvedValueOnce({ ...defaultsRow(), cep: '01001-000' });
      mockFirst.mockResolvedValueOnce({ ...defaultsRow(), cep: '01001-000' }); // final get()

      await get();
      const updated = await update({ superFreteFromCep: '01001-000' });

      expect(mockUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ superFreteFromCep: '01001-000', updatedAt: expect.any(Date) }),
      );
      expect(Object.keys(mockUpdate.mock.calls[0][0])).toEqual(['superFreteFromCep', 'updatedAt']);
      expect(updated.cep).toBe('01001-000');

      // cache was busted by update() — the next get() reads the DB again,
      // even though it's still within the TTL window.
      await get();
      expect(mockFirst).toHaveBeenCalledTimes(3);
    });

    it('seeds the row first when PATCHed before any GET ever ran', async () => {
      mockFirst.mockResolvedValueOnce(null); // no row yet
      mockCreate.mockResolvedValueOnce(defaultsRow());
      mockUpdate.mockResolvedValueOnce({ ...defaultsRow(), cep: '01001-000' });

      const updated = await update({ superFreteFromCep: '01001-000' });

      expect(mockCreate).toHaveBeenCalledTimes(1);
      expect(updated.cep).toBe('01001-000');
    });

    it('round-trips the social and contact fields', async () => {
      mockFirst.mockResolvedValueOnce(defaultsRow());
      mockFirst.mockResolvedValueOnce(defaultsRow());
      
      const updatedFields = {
        whatsappUrl: 'https://wa.me/5511999999999',
        instagramUrl: 'https://instagram.com/essenciacosmica',
        tiktokUrl: 'https://tiktok.com/@essenciacosmica',
        contactEmail: 'contato@lojaessenciacosmica.com.br'
      };
      
      mockUpdate.mockResolvedValueOnce({ ...defaultsRow(), ...updatedFields });

      const updated = await update(updatedFields);

      expect(mockUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          ...updatedFields,
          updatedAt: expect.any(Date),
        }),
      );
      expect(updated.whatsappUrl).toBe(updatedFields.whatsappUrl);
      expect(updated.instagramUrl).toBe(updatedFields.instagramUrl);
      expect(updated.tiktokUrl).toBe(updatedFields.tiktokUrl);
      expect(updated.contactEmail).toBe(updatedFields.contactEmail);
    });
  });

  describe('assertConfigured', () => {
    it('throws InfrastructureError when cnpj is empty', async () => {
      mockFirst.mockResolvedValueOnce({ ...defaultsRow(), cnpj: '', superFreteFromCep: '01001-000' });

      await expect(assertConfigured()).rejects.toThrow(InfrastructureError);
    });

    it('throws InfrastructureError when superFreteFromCep is empty', async () => {
      mockFirst.mockResolvedValueOnce({ ...defaultsRow(), cnpj: '12.345.678/0001-90', superFreteFromCep: '' });

      await expect(assertConfigured()).rejects.toThrow(InfrastructureError);
    });

    const completeFiscalFields = {
      cnpj: '12.345.678/0001-90',
      superFreteFromCep: '01001-000',
      superFretePlatformName: 'Essência Cósmica',
      superFreteContactEmail: 'contato@lojaessenciacosmica.com.br',
      razaoSocial: 'Essência Cósmica Comércio de Cosméticos LTDA',
      inscricaoEstadual: '110042490114',
      logradouro: 'Rua das Flores',
      numero: '123',
      bairro: 'Centro',
      municipio: 'São Paulo',
      cep: '01001-000',
      uf: 'SP',
    };

    it('passes when both cnpj and superFreteFromCep are set', async () => {
      mockFirst.mockResolvedValueOnce({
        ...defaultsRow(),
        ...completeFiscalFields,
      });

      await expect(assertConfigured()).resolves.toBeUndefined();
    });

    it.each([
      'razaoSocial',
      'inscricaoEstadual',
      'logradouro',
      'numero',
      'bairro',
      'municipio',
      'cep',
      'uf',
    ] as const)('throws InfrastructureError when %s is blank', async (field) => {
      mockFirst.mockResolvedValueOnce({
        ...defaultsRow(),
        ...completeFiscalFields,
        [field]: '',
      });

      await expect(assertConfigured()).rejects.toThrow(InfrastructureError);
    });

    it('resolves when every fiscal/address field plus the existing checks are real, non-blank values', async () => {
      mockFirst.mockResolvedValueOnce({
        ...defaultsRow(),
        ...completeFiscalFields,
      });

      await expect(assertConfigured()).resolves.toBeUndefined();
    });

    it('throws InfrastructureError when superFretePlatformName is still the placeholder', async () => {
      mockFirst.mockResolvedValueOnce({
        ...defaultsRow(),
        cnpj: '12.345.678/0001-90',
        superFreteFromCep: '01001-000',
        superFretePlatformName: PLACEHOLDER_SUPERFRETE_PLATFORM_NAME,
        superFreteContactEmail: 'contato@lojaessenciacosmica.com.br',
      });

      await expect(assertConfigured()).rejects.toThrow(InfrastructureError);
    });

    it('throws InfrastructureError when superFreteContactEmail is still the placeholder', async () => {
      mockFirst.mockResolvedValueOnce({
        ...defaultsRow(),
        cnpj: '12.345.678/0001-90',
        superFreteFromCep: '01001-000',
        superFretePlatformName: 'Essência Cósmica',
        superFreteContactEmail: PLACEHOLDER_SUPERFRETE_CONTACT_EMAIL,
      });

      await expect(assertConfigured()).rejects.toThrow(InfrastructureError);
    });

    it('passes when the SuperFrete identity fields are real, non-placeholder values', async () => {
      mockFirst.mockResolvedValueOnce({
        ...defaultsRow(),
        ...completeFiscalFields,
      });

      await expect(assertConfigured()).resolves.toBeUndefined();
    });
  });
});

describe('StoreConfigService — environment fallbacks for blank fields', () => {
  const complete = {
    cnpj: '11222333000181',
    superFreteFromCep: '01001000',
    superFretePlatformName: 'Essência Cósmica',
    superFreteContactEmail: 'contato@lojaessenciacosmica.com.br',
    razaoSocial: 'Essência Cósmica LTDA',
    inscricaoEstadual: '110042490114',
    logradouro: 'Rua das Flores',
    numero: '123',
    bairro: 'Centro',
    municipio: 'São Paulo',
    cep: '01001000',
    uf: 'SP',
  };

  it('a blank stored field uses its environment value, and the completeness check passes', async () => {
    process.env.STORE_INSCRICAO_ESTADUAL = '999888777';
    mockFirst.mockResolvedValue({ ...defaultsRow(), ...complete, inscricaoEstadual: '' });

    expect((await get()).inscricaoEstadual).toBe('999888777');
    await expect(assertConfigured()).resolves.toBeUndefined();
  });

  it('a stored value wins over the environment', async () => {
    process.env.SUPERFRETE_FROM_CEP = '01310930';
    mockFirst.mockResolvedValue({ ...defaultsRow(), superFreteFromCep: '01553020' });

    expect((await get()).superFreteFromCep).toBe('01553020');
  });

  it('a seeded placeholder counts as blank', async () => {
    process.env.SUPERFRETE_PLATFORM_NAME = 'Essência Cósmica Dev';
    process.env.SUPERFRETE_CONTACT_EMAIL = 'dev@example.com';
    mockFirst.mockResolvedValue({
      ...defaultsRow(),
      superFretePlatformName: PLACEHOLDER_SUPERFRETE_PLATFORM_NAME,
      superFreteContactEmail: PLACEHOLDER_SUPERFRETE_CONTACT_EMAIL,
    });

    const config = await get();
    expect(config.superFretePlatformName).toBe('Essência Cósmica Dev');
    expect(config.superFreteContactEmail).toBe('dev@example.com');
  });

  it('a null optional field falls back too', async () => {
    process.env.STORE_MUNICIPIO_IBGE = '3550308';
    mockFirst.mockResolvedValue({ ...defaultsRow(), municipioIbge: null });

    expect((await get()).municipioIbge).toBe('3550308');
  });

  it('production uses the fallback too', async () => {
    process.env.APP_ENV = 'production';
    process.env.STORE_RAZAO_SOCIAL = 'Essência Cósmica LTDA';
    mockFirst.mockResolvedValue({ ...defaultsRow(), razaoSocial: '' });

    expect((await get()).razaoSocial).toBe('Essência Cósmica LTDA');
  });

  it('neither stored nor environment value leaves the completeness check failing', async () => {
    mockFirst.mockResolvedValue({ ...defaultsRow(), ...complete, inscricaoEstadual: '' });

    await expect(assertConfigured()).rejects.toThrow(InfrastructureError);
  });

  it('getFresh() returns the effective configuration as well', async () => {
    process.env.STORE_CNPJ = '11222333000181';
    mockFirst.mockResolvedValue({ ...defaultsRow(), cnpj: '' });

    expect((await getFresh()).cnpj).toBe('11222333000181');
  });

  it('getStored() returns the stored values, never an environment value', async () => {
    process.env.STORE_INSCRICAO_ESTADUAL = '999888777';
    mockFirst.mockResolvedValue({ ...defaultsRow(), inscricaoEstadual: '' });

    expect((await getStored()).inscricaoEstadual).toBe('');
  });

  it('without a database (DATABASE_URL unset) resolves from the environment alone', async () => {
    delete process.env.DATABASE_URL;
    process.env.SUPERFRETE_PLATFORM_NAME = 'Essência Cósmica';
    process.env.SUPERFRETE_CONTACT_EMAIL = 'ops@example.com';

    const config = await get();

    expect(mockFirst).not.toHaveBeenCalled();
    expect(mockCreate).not.toHaveBeenCalled();
    expect(config.superFretePlatformName).toBe('Essência Cósmica');
    expect(config.superFreteContactEmail).toBe('ops@example.com');
  });

  describe('getLaunchReadiness', () => {
    const validConfig = () => ({
      ...defaultsRow(),
      cnpj: '12345678000195',
      razaoSocial: 'Essência Cosmica Ltda',
      inscricaoEstadual: '123456789',
      logradouro: 'Rua das Flores',
      numero: '123',
      bairro: 'Centro',
      municipio: 'São Paulo',
      cep: '01001000',
      uf: 'SP',
      superFreteFromCep: '01001000',
      superFretePlatformName: 'EssenciaCosmica',
      superFreteContactEmail: 'contato@lojaessenciacosmica.com.br',
      contactEmail: 'contato@lojaessenciacosmica.com.br',
      whatsappUrl: 'https://wa.me/5511999999999',
    });

    beforeEach(() => {
      mockHasSellable.mockResolvedValue(true);
    });

    it('returns isReady: true when all readiness checks pass', async () => {
      mockFirst.mockResolvedValue(validConfig());
      mockProductFirst.mockResolvedValue({ id: 'prod-1' });
      mockCategoryFirst.mockResolvedValue({ id: 'cat-1', isActive: true });
      mockPackagingFirst.mockResolvedValue({ id: 'pack-1', isActive: true, isPlaceholder: false });

      const readiness = await getLaunchReadiness();

      expect(readiness.isReady).toBe(true);
      expect(readiness.checks).toEqual({
        config: true,
        product: true,
        category: true,
        packaging: true,
        contact: true,
      });
      expect(readiness.isLaunched).toBe(false);
      expect(readiness.launchedAt).toBeNull();
    });

    it('returns checks.config: false when store configuration is incomplete', async () => {
      mockFirst.mockResolvedValue({ ...validConfig(), cnpj: '' });
      mockProductFirst.mockResolvedValue({ id: 'prod-1' });
      mockCategoryFirst.mockResolvedValue({ id: 'cat-1', isActive: true });
      mockPackagingFirst.mockResolvedValue({ id: 'pack-1', isActive: true, isPlaceholder: false });

      const readiness = await getLaunchReadiness();

      expect(readiness.isReady).toBe(false);
      expect(readiness.checks.config).toBe(false);
    });

    // product-media-required-to-sell: "a product exists" became "a product is on
    // sale with complete media and fiscal fields".
    it('returns checks.product: false when no product is on sale with complete data', async () => {
      mockFirst.mockResolvedValue(validConfig());
      mockHasSellable.mockResolvedValue(false);
      mockCategoryFirst.mockResolvedValue({ id: 'cat-1', isActive: true });
      mockPackagingFirst.mockResolvedValue({ id: 'pack-1', isActive: true, isPlaceholder: false });

      const readiness = await getLaunchReadiness();

      expect(readiness.isReady).toBe(false);
      expect(readiness.checks.product).toBe(false);
    });

    it.each([
      ['no contact e-mail', { contactEmail: null }],
      ['no social or WhatsApp link', { whatsappUrl: null, instagramUrl: null, tiktokUrl: null }],
    ])('returns checks.contact: false with %s (AD35)', async (_label, over) => {
      mockFirst.mockResolvedValue({ ...validConfig(), ...over });
      mockCategoryFirst.mockResolvedValue({ id: 'cat-1', isActive: true });
      mockPackagingFirst.mockResolvedValue({ id: 'pack-1', isActive: true, isPlaceholder: false });

      const readiness = await getLaunchReadiness();

      expect(readiness.isReady).toBe(false);
      expect(readiness.checks.contact).toBe(false);
    });

    it('returns checks.category: false when no active category exists', async () => {
      mockFirst.mockResolvedValue(validConfig());
      mockProductFirst.mockResolvedValue({ id: 'prod-1' });
      mockCategoryFirst.mockResolvedValue(null);
      mockPackagingFirst.mockResolvedValue({ id: 'pack-1', isActive: true, isPlaceholder: false });

      const readiness = await getLaunchReadiness();

      expect(readiness.isReady).toBe(false);
      expect(readiness.checks.category).toBe(false);
    });

    it('returns checks.packaging: false when no active packaging box exists or only placeholder', async () => {
      mockFirst.mockResolvedValue(validConfig());
      mockProductFirst.mockResolvedValue({ id: 'prod-1' });
      mockCategoryFirst.mockResolvedValue({ id: 'cat-1', isActive: true });
      mockPackagingFirst.mockResolvedValue(null);

      const readinessNoBox = await getLaunchReadiness();
      expect(readinessNoBox.isReady).toBe(false);
      expect(readinessNoBox.checks.packaging).toBe(false);

      // Only an active placeholder exists: the query (which filters like the DB) finds nothing.
      const onlyPlaceholder = [{ id: 'pack-placeholder', isActive: true, isPlaceholder: true }];
      mockPackagingWhere.mockImplementation((filter: Record<string, unknown>) => ({
        first: async () =>
          onlyPlaceholder.find((b) => Object.entries(filter).every(([k, v]) => b[k as keyof typeof b] === v)) ?? null,
      }));
      const readinessPlaceholder = await getLaunchReadiness();
      expect(readinessPlaceholder.isReady).toBe(false);
      expect(readinessPlaceholder.checks.packaging).toBe(false);
    });

    it('looks for an active non-placeholder box, so an active placeholder listed first does not hide a real one', async () => {
      mockFirst.mockResolvedValue(validConfig());
      mockProductFirst.mockResolvedValue({ id: 'prod-1' });
      mockCategoryFirst.mockResolvedValue({ id: 'cat-1', isActive: true });
      // The DB holds an active placeholder and an active real box; `.first()`
      // must be asked for the real one, not handed whichever comes first.
      const boxes = [
        { id: 'pack-placeholder', isActive: true, isPlaceholder: true },
        { id: 'pack-real', isActive: true, isPlaceholder: false },
      ];
      mockPackagingWhere.mockImplementation((filter: Record<string, unknown>) => ({
        first: async () => boxes.find((b) => Object.entries(filter).every(([k, v]) => b[k as keyof typeof b] === v)) ?? null,
      }));

      const readiness = await getLaunchReadiness();

      expect(readiness.checks.packaging).toBe(true);
      expect(readiness.isReady).toBe(true);
    });
  });

  describe('launchStore', () => {
    const validConfig = () => ({
      ...defaultsRow(),
      cnpj: '12345678000195',
      razaoSocial: 'Essência Cosmica Ltda',
      inscricaoEstadual: '123456789',
      logradouro: 'Rua das Flores',
      numero: '123',
      bairro: 'Centro',
      municipio: 'São Paulo',
      cep: '01001000',
      uf: 'SP',
      superFreteFromCep: '01001000',
      superFretePlatformName: 'EssenciaCosmica',
      superFreteContactEmail: 'contato@lojaessenciacosmica.com.br',
      // AD35: readiness now also needs the store's contact.
      contactEmail: 'contato@lojaessenciacosmica.com.br',
      whatsappUrl: 'https://wa.me/5511999999999',
    });

    it('rejects with ConflictError when store is not ready to launch', async () => {
      mockFirst.mockResolvedValue({ ...validConfig(), cnpj: '' });
      mockProductFirst.mockResolvedValue(null);
      mockCategoryFirst.mockResolvedValue(null);
      mockPackagingFirst.mockResolvedValue(null);

      await expect(launchStore()).rejects.toThrow(ConflictError);
    });

    it('sets isLaunched to true and returns updated config when ready', async () => {
      mockFirst.mockResolvedValue(validConfig());
      mockProductFirst.mockResolvedValue({ id: 'prod-1' });
      mockCategoryFirst.mockResolvedValue({ id: 'cat-1', isActive: true });
      mockPackagingFirst.mockResolvedValue({ id: 'pack-1', isActive: true, isPlaceholder: false });

      const updatedRow = {
        ...validConfig(),
        isLaunched: true,
        launchedAt: new Date().toISOString(),
      };
      mockUpdate.mockResolvedValue(updatedRow);

      const result = await launchStore();

      expect(mockUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          isLaunched: true,
          launchedAt: expect.any(String),
        }),
      );
      expect(result.isLaunched).toBe(true);
    });
  });

  describe('isStoreLaunched', () => {
    it('returns false when isLaunched is false in store config', async () => {
      mockFirst.mockResolvedValue({
        ...defaultsRow(),
        isLaunched: false,
      });

      const launched = await isStoreLaunched();
      expect(launched).toBe(false);
    });

    it('returns true when isLaunched is true in store config', async () => {
      mockFirst.mockResolvedValue({
        ...defaultsRow(),
        isLaunched: true,
      });

      const launched = await isStoreLaunched();
      expect(launched).toBe(true);
    });
  });
});
