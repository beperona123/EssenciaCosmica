import { ValidationError } from '@/lib/errors';
import { AddressService } from './address.service';

const mockAddressAll = jest.fn();
const mockAddressWhere = jest.fn((..._args: unknown[]) => ({ all: mockAddressAll }));
jest.mock('@/prisma/db', () => ({
  db: {
    orm: {
      public: {
        Address: {
          where: (...args: unknown[]) => mockAddressWhere(...args),
        },
      },
    },
  },
}));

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
};

describe('AddressService.assertMatchesCep', () => {
  beforeEach(() => jest.clearAllMocks());

  it('passes when city and UF match, ignoring accents, case, apostrophe style and spacing', async () => {
    mockLookup.mockResolvedValue({ ok: true, value: SANTA_BARBARA });

    await expect(
      AddressService.assertMatchesCep({ cep: '13450-000', city: '  santa barbara d’oeste ', state: 'sp' }),
    ).resolves.toBeUndefined();
    expect(mockLookup).toHaveBeenCalledWith('13450-000');
  });

  it('treats hyphens and spaces in a city name alike ("Embu Guaçu" is "Embu-Guaçu")', async () => {
    mockLookup.mockResolvedValue({ ok: true, value: { ...SANTA_BARBARA, city: 'Embu-Guaçu' } });

    await expect(
      AddressService.assertMatchesCep({ cep: '06900-000', city: 'Embu Guaçu', state: 'SP' }),
    ).resolves.toBeUndefined();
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
    ).resolves.toBeUndefined();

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
    ).resolves.toBeUndefined();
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
    }
  });
});
