import { ValidationError } from '@/lib/errors';
import { AddressService } from './address.service';

jest.mock('@/prisma/db', () => ({ db: {} }));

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

  it('rejects a UF that differs from the CEP, naming the field', async () => {
    mockLookup.mockResolvedValue({ ok: true, value: SANTA_BARBARA });

    const attempt = AddressService.assertMatchesCep({ cep: '13450-000', city: "Santa Bárbara d'Oeste", state: 'RJ' });
    await expect(attempt).rejects.toBeInstanceOf(ValidationError);
    await expect(attempt).rejects.toThrow('O estado não corresponde ao CEP.');
  });

  it('rejects a city that differs from the CEP, naming the field', async () => {
    mockLookup.mockResolvedValue({ ok: true, value: SANTA_BARBARA });

    await expect(
      AddressService.assertMatchesCep({ cep: '13450-000', city: 'Campinas', state: 'SP' }),
    ).rejects.toThrow('A cidade não corresponde ao CEP.');
  });

  it('rejects a CEP that does not exist', async () => {
    mockLookup.mockResolvedValue({ ok: false, error: { kind: 'NOT_FOUND' } });

    const attempt = AddressService.assertMatchesCep({ cep: '99999-999', city: 'Qualquer', state: 'SP' });
    await expect(attempt).rejects.toBeInstanceOf(ValidationError);
    await expect(attempt).rejects.toThrow('CEP não encontrado.');
  });

  it('accepts when the lookup is unavailable, so an outage never blocks a buyer', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    mockLookup.mockResolvedValue({ ok: false, error: { kind: 'UNAVAILABLE' } });

    await expect(
      AddressService.assertMatchesCep({ cep: '01310-100', city: 'Qualquer', state: 'SP' }),
    ).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
