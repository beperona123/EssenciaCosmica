import { InfrastructureError } from '@/lib/errors';

const mockFirst = jest.fn();
const mockCreate = jest.fn();
const mockUpdate = jest.fn();
const mockWhere = jest.fn(() => ({ update: mockUpdate }));

jest.mock('@/prisma/db', () => ({
  db: {
    orm: {
      public: {
        StoreConfig: {
          first: mockFirst,
          create: mockCreate,
          where: mockWhere,
        },
      },
    },
  },
}));

import {
  get,
  getFresh,
  update,
  assertConfigured,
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
  nfeAmbiente: 'homologacao',
  nfeSerie: 1,
  superFreteEnvironment: 'sandbox',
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

beforeEach(() => {
  mockFirst.mockReset();
  mockCreate.mockReset();
  mockUpdate.mockReset();
  mockWhere.mockClear();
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
      expect(config.superFreteEnvironment).toBe('sandbox');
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
        contactEmail: 'contato@essenciacosmica.com.br'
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
      superFreteContactEmail: 'contato@essenciacosmica.com.br',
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
        superFreteContactEmail: 'contato@essenciacosmica.com.br',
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
