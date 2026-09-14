import { ExternalServiceError, InfrastructureError, ValidationError } from '@/lib/errors';
import type { StoreConfig } from '@/services/config/store-config.service';

const mockGetStoreConfig = jest.fn();
jest.mock('@/services/config/store-config.service', () => ({
  get: () => mockGetStoreConfig(),
}));

import { SuperFreteService } from './superfrete.service';

const originalFetch = global.fetch;
const originalToken = process.env.SUPERFRETE_TOKEN;
const originalApiBase = process.env.SUPERFRETE_API_BASE;

const VALID_PACKAGE = { heightCm: 10, widthCm: 20, lengthCm: 30, weightKg: 1 };

function mockStoreConfig(overrides: Partial<StoreConfig> = {}) {
  mockGetStoreConfig.mockResolvedValue({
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
    focusNfeEnvironment: 'homologacao',
    nfeSerie: 1,
    superFreteEnvironment: 'sandbox',
    superFreteFromCep: '01310100',
    superFretePlatformName: 'Essência Cósmica',
    superFreteContactEmail: 'contato@essenciacosmica.com',
    defaultServiceIds: '1,2,17',
    insuranceDefaultEnabled: false,
    packingFillFactor: '1.30',
    packingMaxBoxes: 3,
    walletLowBalanceThreshold: null,
    concurrentLabelCap: 5,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  });
}

describe('SuperFreteService', () => {
  beforeEach(() => {
    process.env.SUPERFRETE_TOKEN = 'test-token';
    global.fetch = jest.fn();
    mockStoreConfig();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(() => {
    global.fetch = originalFetch;
    if (originalToken === undefined) delete process.env.SUPERFRETE_TOKEN;
    else process.env.SUPERFRETE_TOKEN = originalToken;
    if (originalApiBase === undefined) delete process.env.SUPERFRETE_API_BASE;
    else process.env.SUPERFRETE_API_BASE = originalApiBase;
  });

  it('throws InfrastructureError when SUPERFRETE_TOKEN is unset, without calling fetch', async () => {
    delete process.env.SUPERFRETE_TOKEN;

    await expect(
      SuperFreteService.calculate({
        fromCep: '01310100',
        toCep: '20040020',
        serviceIds: [1, 2],
        package: VALID_PACKAGE,
      }),
    ).rejects.toThrow(InfrastructureError);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('sends from/to/services/package and the Bearer + User-Agent headers', async () => {
    process.env.SUPERFRETE_API_BASE = 'https://sandbox.superfrete.com/api/v0';
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => [
        { id: 1, name: 'PAC', price: '23.61', company: { name: 'Correios' }, delivery_time: 5, delivery_range: { min: 4, max: 6 }, error: null },
      ],
    });

    await SuperFreteService.calculate({
      fromCep: '01310100',
      toCep: '20040020',
      serviceIds: [1, 2],
      package: VALID_PACKAGE,
      insuranceValue: 150,
    });

    const [url, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(url).toBe('https://sandbox.superfrete.com/api/v0/calculator');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer test-token');
    expect(init.headers['User-Agent']).toBe('Essência Cósmica (contato@essenciacosmica.com)');
    expect(init.headers['Content-Type']).toBe('application/json');

    const body = JSON.parse(init.body);
    expect(body.from).toEqual({ postal_code: '01310100' });
    expect(body.to).toEqual({ postal_code: '20040020' });
    expect(body.services).toBe('1,2');
    expect(body.package).toEqual({ height: 10, width: 20, length: 30, weight: 1 });
    expect(body.options.insurance_value).toBe(150);
  });

  it('maps the option array into normalised quote options', async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => [
        {
          id: 1,
          name: 'PAC',
          price: '23.61',
          company: { name: 'Correios' },
          delivery_time: 5,
          delivery_range: { min: 4, max: 6 },
          error: null,
        },
      ],
    });

    const options = await SuperFreteService.calculate({
      fromCep: '01310100',
      toCep: '20040020',
      serviceIds: [1],
      package: VALID_PACKAGE,
    });

    expect(options).toEqual([
      {
        serviceId: 1,
        name: 'PAC',
        carrier: 'Correios',
        price: 23.61,
        deliveryDays: 5,
        deliveryRangeMin: 4,
        deliveryRangeMax: 6,
      },
    ]);
  });

  it('filters out options the carrier marked as errored', async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => [
        { id: 1, name: 'PAC', price: '23.61', company: { name: 'Correios' }, delivery_time: 5, delivery_range: { min: 4, max: 6 }, error: null },
        { id: 2, name: 'SEDEX', price: null, company: { name: 'Correios' }, delivery_time: null, delivery_range: null, error: 'Serviço indisponível' },
      ],
    });

    const options = await SuperFreteService.calculate({
      fromCep: '01310100',
      toCep: '20040020',
      serviceIds: [1, 2],
      package: VALID_PACKAGE,
    });

    expect(options).toHaveLength(1);
    expect(options[0].serviceId).toBe(1);
  });

  it('throws ExternalServiceError when the network call itself fails', async () => {
    (global.fetch as jest.Mock).mockRejectedValue(new Error('network down'));

    await expect(
      SuperFreteService.calculate({
        fromCep: '01310100',
        toCep: '20040020',
        serviceIds: [1],
        package: VALID_PACKAGE,
      }),
    ).rejects.toThrow(ExternalServiceError);
  });

  it('throws ExternalServiceError on a non-ok response', async () => {
    (global.fetch as jest.Mock).mockResolvedValue({ ok: false, json: async () => ({}) });

    await expect(
      SuperFreteService.calculate({
        fromCep: '01310100',
        toCep: '20040020',
        serviceIds: [1],
        package: VALID_PACKAGE,
      }),
    ).rejects.toThrow(ExternalServiceError);
  });

  it('throws a local ValidationError for an invalid CEP, without calling fetch', async () => {
    await expect(
      SuperFreteService.calculate({
        fromCep: '0131010', // 7 digits
        toCep: '20040020',
        serviceIds: [1],
        package: VALID_PACKAGE,
      }),
    ).rejects.toThrow(ValidationError);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('throws a local ValidationError for an out-of-bounds package, without calling fetch', async () => {
    await expect(
      SuperFreteService.calculate({
        fromCep: '01310100',
        toCep: '20040020',
        serviceIds: [1],
        package: { heightCm: 200, widthCm: 20, lengthCm: 30, weightKg: 1 }, // exceeds 150cm side max
      }),
    ).rejects.toThrow(ValidationError);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  describe('MOCK_SUPERFRETE', () => {
    const originalMock = process.env.MOCK_SUPERFRETE;

    beforeEach(() => {
      process.env.MOCK_SUPERFRETE = '1';
    });

    afterEach(() => {
      if (originalMock === undefined) delete process.env.MOCK_SUPERFRETE;
      else process.env.MOCK_SUPERFRETE = originalMock;
    });

    it('returns canned options with no network call and no token required', async () => {
      delete process.env.SUPERFRETE_TOKEN;

      const options = await SuperFreteService.calculate({
        fromCep: '01310100',
        toCep: '20040020',
        serviceIds: [1, 2],
        package: VALID_PACKAGE,
      });

      expect(global.fetch).not.toHaveBeenCalled();
      expect(options.map((o) => o.serviceId)).toEqual([1, 2]);
      expect(options[0].price).toBeGreaterThan(0);
    });
  });
});
