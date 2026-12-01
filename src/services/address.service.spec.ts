import { ValidationError } from '@/lib/errors';
import { AddressService } from './address.service';

const mockAddressAll = jest.fn();
const mockAddressFirst = jest.fn();
const mockAddressUpdate = jest.fn();
const mockAddressUpdateAndCount = jest.fn();
const mockAddressAggregate = jest.fn().mockResolvedValue({ count: 0 });
const mockAddressCreate = jest.fn();
const mockAddressWhere = jest.fn((..._args: unknown[]) => ({
  all: mockAddressAll,
  first: mockAddressFirst,
  update: mockAddressUpdate,
  updateAndCount: mockAddressUpdateAndCount,
  aggregate: mockAddressAggregate,
}));
jest.mock('@/prisma/db', () => {
  const orm = {
    public: {
      Address: {
        where: (...args: unknown[]) => mockAddressWhere(...args),
        create: (...args: unknown[]) => mockAddressCreate(...args),
      },
    },
  };
  return {
    db: {
      orm,
      // Address writes run under a user-row lock (fix-address-and-otp-races): the
      // transaction hands the same ORM mock to the callback; the lock query yields nothing.
      transaction: (work: (tx: unknown) => unknown) => work({ orm, query: async function* () {} }),
      raw: { sql: () => ({ returnsRow: () => ({ build: () => ({}) }) }) },
    },
  };
});

const mockLookup = jest.fn();
jest.mock('@/services/address/cep.service', () => ({
  CepService: { lookup: (...args: unknown[]) => mockLookup(...args) },
}));

const SANTA_BARBARA = {
  cep: '13450000',
  street: '',
  neighborhood: '',
  city: "Santa Bárbara d'Oeste",
  state: 'SP',
  ibge: '3545803',
};

describe('AddressService.assertMatchesCep', () => {
  beforeEach(() => jest.clearAllMocks());

  it('passes when city and UF match, ignoring accents, case, apostrophe style and spacing', async () => {
    mockLookup.mockResolvedValue({ ok: true, value: SANTA_BARBARA });

    await expect(
      AddressService.assertMatchesCep({ cep: '13450-000', city: '  santa barbara d’oeste ', state: 'sp' }),
    ).resolves.toEqual({ ibge: '3545803' });
    expect(mockLookup).toHaveBeenCalledWith('13450-000');
  });

  it('treats hyphens and spaces in a city name alike ("Embu Guaçu" is "Embu-Guaçu")', async () => {
    mockLookup.mockResolvedValue({ ok: true, value: { ...SANTA_BARBARA, city: 'Embu-Guaçu', ibge: '3515103' } });

    await expect(
      AddressService.assertMatchesCep({ cep: '06900-000', city: 'Embu Guaçu', state: 'SP' }),
    ).resolves.toEqual({ ibge: '3515103' });
  });

  it("rejects a UF that differs from the CEP, naming the CEP's UF", async () => {
    mockLookup.mockResolvedValue({ ok: true, value: SANTA_BARBARA });

    const attempt = AddressService.assertMatchesCep({ cep: '13450-000', city: "Santa Bárbara d'Oeste", state: 'RJ' });
    await expect(attempt).rejects.toBeInstanceOf(ValidationError);
    await expect(attempt).rejects.toThrow('O estado não corresponde ao CEP. Este CEP é de SP — São Paulo.');
  });

  it('accepts a city that differs from the CEP and logs a warning without personal data', async () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    mockLookup.mockResolvedValue({ ok: true, value: SANTA_BARBARA });

    await expect(
      AddressService.assertMatchesCep({ cep: '13450-000', city: 'Campinas', state: 'SP' }),
    ).resolves.toEqual({ ibge: '3545803' });

    expect(warnSpy).toHaveBeenCalledTimes(1);
    const logged = warnSpy.mock.calls.flat().join(' ');
    expect(logged).not.toMatch(/Campinas|Santa B|13450/);
    warnSpy.mockRestore();
  });

  it('rejects a CEP that does not exist', async () => {
    mockLookup.mockResolvedValue({ ok: false, error: { kind: 'NOT_FOUND' } });

    const attempt = AddressService.assertMatchesCep({ cep: '99999-999', city: 'Qualquer', state: 'SP' });
    await expect(attempt).rejects.toBeInstanceOf(ValidationError);
    await expect(attempt).rejects.toThrow('CEP não encontrado.');
  });

  it('accepts when the lookup is unavailable, so an outage never blocks a buyer', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    mockLookup.mockResolvedValue({ ok: false, error: { kind: 'UNAVAILABLE' } });

    await expect(
      AddressService.assertMatchesCep({ cep: '01310-100', city: 'Qualquer', state: 'SP' }),
    ).resolves.toEqual({ ibge: null });
    expect(errorSpy).toHaveBeenCalled();
    const logged = errorSpy.mock.calls.flat().join(' ');
    expect(logged).not.toContain('01310-100');
    errorSpy.mockRestore();
  });
});

describe('AddressService.getUserAddresses', () => {
  beforeEach(() => jest.clearAllMocks());

  it('returns only customer address fields (no userId or extra columns), main address first', async () => {
    mockAddressAll.mockResolvedValue([
      {
        id: 'addr-secondary',
        userId: 'user-1',
        cep: '02002-000',
        street: 'Rua B',
        number: '20',
        complement: null,
        district: 'Centro',
        city: 'São Paulo',
        state: 'SP',
        ibge: '3550308',
        isMain: false,
        internalFlag: 'secret',
      },
      {
        id: 'addr-main',
        userId: 'user-1',
        cep: '01001-000',
        street: 'Praça da Sé',
        number: '10',
        complement: 'Ap 1',
        district: 'Sé',
        city: 'São Paulo',
        state: 'SP',
        ibge: '3550308',
        isMain: true,
        internalFlag: 'secret',
      },
    ]);

    const result = await AddressService.getUserAddresses('user-1');

    expect(mockAddressWhere).toHaveBeenCalledWith({ userId: 'user-1' });
    expect(result).toHaveLength(2);
    expect(result[0].id).toBe('addr-main');
    expect(result[1].id).toBe('addr-secondary');
    for (const addr of result) {
      expect(Object.keys(addr).sort()).toEqual([
        'cep',
        'city',
        'complement',
        'district',
        'id',
        'isMain',
        'number',
        'state',
        'street',
      ]);
      expect('userId' in addr).toBe(false);
      expect('ibge' in addr).toBe(false);
    }
  });
});

describe('AddressService IBGE persistence on createAddress / updateAddress', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockLookup.mockReset();
    mockAddressAggregate.mockResolvedValue({ count: 0 });
  });

  it('persists ibge returned by assertMatchesCep on createAddress (and null when unavailable)', async () => {
    mockAddressAll.mockResolvedValue([]);
    mockLookup.mockResolvedValueOnce({ ok: true, value: SANTA_BARBARA });
    mockAddressCreate.mockImplementation(async (row: Record<string, unknown>) => ({ ...row }));

    await AddressService.createAddress('user-1', {
      cep: '13450-000',
      street: 'Rua 1',
      number: '10',
      district: 'Centro',
      city: "Santa Bárbara d'Oeste",
      state: 'SP',
    });

    expect(mockAddressCreate).toHaveBeenCalledWith(expect.objectContaining({ ibge: '3545803' }));

    mockLookup.mockResolvedValueOnce({ ok: false, error: { kind: 'UNAVAILABLE' } });
    jest.spyOn(console, 'error').mockImplementation(() => {});
    await AddressService.createAddress('user-1', {
      cep: '13450-000',
      street: 'Rua 1',
      number: '10',
      district: 'Centro',
      city: "Santa Bárbara d'Oeste",
      state: 'SP',
    });
    expect(mockAddressCreate).toHaveBeenLastCalledWith(expect.objectContaining({ ibge: null }));
    jest.restoreAllMocks();
  });

  it('updates ibge when CEP changes and leaves ibge untouched when CEP/city/UF stay identical', async () => {
    mockAddressFirst.mockResolvedValue({
      id: 'addr-1',
      userId: 'user-1',
      cep: '01310-100',
      city: 'São Paulo',
      state: 'SP',
      ibge: '3550308',
      isMain: true,
    });
    mockLookup.mockResolvedValueOnce({
      ok: true,
      value: { ...SANTA_BARBARA, cep: '20040020', city: 'Rio de Janeiro', state: 'RJ', ibge: '3304557' },
    });
    mockAddressUpdate.mockImplementation(async (patch: Record<string, unknown>) => ({ id: 'addr-1', ...patch }));

    await AddressService.updateAddress('user-1', 'addr-1', {
      cep: '20040-020',
      city: 'Rio de Janeiro',
      state: 'RJ',
    });
    expect(mockAddressUpdate).toHaveBeenCalledWith(expect.objectContaining({ ibge: '3304557' }));

    mockAddressUpdate.mockClear();
    await AddressService.updateAddress('user-1', 'addr-1', { number: '200' });
    expect(mockLookup).toHaveBeenCalledTimes(1);
    expect(mockAddressUpdate).toHaveBeenCalledWith({ number: '200' });
  });

  it('normalizes invalid non-7-digit ibge codes to null in assertMatchesCep', async () => {
    mockLookup.mockResolvedValueOnce({ ok: true, value: { ...SANTA_BARBARA, ibge: '35458' } });

    await expect(
      AddressService.assertMatchesCep({ cep: '13450-000', city: "Santa Bárbara d'Oeste", state: 'SP' }),
    ).resolves.toEqual({ ibge: null });
  });
});
