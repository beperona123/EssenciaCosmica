import { redis } from '@/lib/redis';
import { CepService } from './cep.service';

jest.mock('@/lib/redis', () => ({
  redis: { get: jest.fn(), set: jest.fn() },
}));

const mockedRedis = redis as unknown as { get: jest.Mock; set: jest.Mock };
const fetchMock = jest.fn();

const VIACEP_PAULISTA = {
  cep: '01310-100',
  logradouro: 'Avenida Paulista',
  complemento: 'de 612 a 1510 - lado par',
  bairro: 'Bela Vista',
  localidade: 'São Paulo',
  uf: 'SP',
  ibge: '3550308',
};

const BRASILAPI_PAULISTA = {
  cep: '01310100',
  state: 'SP',
  city: 'São Paulo',
  neighborhood: 'Bela Vista',
  street: 'Avenida Paulista',
  service: 'open-cep',
  ibge: { city: '3550308', state: '35' },
};

const PAULISTA = {
  cep: '01310100',
  street: 'Avenida Paulista',
  neighborhood: 'Bela Vista',
  city: 'São Paulo',
  state: 'SP',
  ibge: '3550308',
};

function json(body: unknown, status = 200) {
  return Promise.resolve({ ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body) });
}

const viaCepCalls = () => fetchMock.mock.calls.filter(([url]) => String(url).includes('viacep.com.br'));
const brasilApiCalls = () => fetchMock.mock.calls.filter(([url]) => String(url).includes('brasilapi.com.br'));

describe('CepService.lookup', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = fetchMock as unknown as typeof fetch;
    mockedRedis.get.mockResolvedValue(null);
    mockedRedis.set.mockResolvedValue('OK');
    delete process.env.MOCK_CEP_LOOKUP;
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  describe('providers', () => {
    it('answers from ViaCEP when it finds the CEP, without calling BrasilAPI', async () => {
      fetchMock.mockImplementation(() => json(VIACEP_PAULISTA));

      const result = await CepService.lookup('01310-100');

      expect(result).toEqual({ ok: true, value: PAULISTA });
      expect(viaCepCalls()).toHaveLength(1);
      expect(String(viaCepCalls()[0][0])).toBe('https://viacep.com.br/ws/01310100/json/');
      expect(brasilApiCalls()).toHaveLength(0);
    });

    it('is NOT_FOUND when ViaCEP says "erro" and BrasilAPI 404s', async () => {
      fetchMock.mockImplementation((url: string) =>
        url.includes('viacep') ? json({ erro: 'true' }) : json({ name: 'CepPromiseError' }, 404),
      );

      expect(await CepService.lookup('99999-999')).toEqual({ ok: false, error: { kind: 'NOT_FOUND' } });
    });

    it('is NOT_FOUND when ViaCEP says "erro" and BrasilAPI fails', async () => {
      fetchMock.mockImplementation((url: string) =>
        url.includes('viacep') ? json({ erro: true }) : Promise.reject(new Error('network')),
      );

      expect(await CepService.lookup('99999999')).toEqual({ ok: false, error: { kind: 'NOT_FOUND' } });
    });

    it('falls back to BrasilAPI when ViaCEP times out', async () => {
      fetchMock.mockImplementation((url: string) =>
        url.includes('viacep')
          ? Promise.reject(new DOMException('The operation timed out.', 'TimeoutError'))
          : json(BRASILAPI_PAULISTA),
      );

      expect(await CepService.lookup('01310-100')).toEqual({ ok: true, value: PAULISTA });
      expect(String(brasilApiCalls()[0][0])).toBe('https://brasilapi.com.br/api/cep/v2/01310100');
    });

    it('falls back to BrasilAPI when ViaCEP answers 5xx', async () => {
      fetchMock.mockImplementation((url: string) =>
        url.includes('viacep') ? json({}, 502) : json(BRASILAPI_PAULISTA),
      );

      expect(await CepService.lookup('01310-100')).toEqual({ ok: true, value: PAULISTA });
    });

    it('is UNAVAILABLE when both providers fail', async () => {
      fetchMock.mockImplementation((url: string) =>
        url.includes('viacep') ? Promise.reject(new Error('network')) : json({ type: 'service_error' }, 500),
      );

      expect(await CepService.lookup('01310-100')).toEqual({ ok: false, error: { kind: 'UNAVAILABLE' } });
    });

    it('is UNAVAILABLE (not NOT_FOUND) when ViaCEP fails and BrasilAPI 404s — its 404 mixes both cases', async () => {
      fetchMock.mockImplementation((url: string) =>
        url.includes('viacep') ? Promise.reject(new Error('network')) : json({ type: 'service_error' }, 404),
      );

      expect(await CepService.lookup('01310-100')).toEqual({ ok: false, error: { kind: 'UNAVAILABLE' } });
    });

    it('gives every provider call a 3s timeout signal', async () => {
      const timeout = jest.spyOn(AbortSignal, 'timeout');
      fetchMock.mockImplementation((url: string) =>
        url.includes('viacep') ? Promise.reject(new Error('network')) : json(BRASILAPI_PAULISTA),
      );

      await CepService.lookup('01310-100');

      expect(timeout).toHaveBeenCalledTimes(2);
      expect(timeout).toHaveBeenCalledWith(3000);
      for (const [, init] of fetchMock.mock.calls) {
        expect((init as RequestInit).signal).toBeDefined();
      }
      timeout.mockRestore();
    });

    it('keeps an empty street for a CEP that covers a whole city', async () => {
      fetchMock.mockImplementation(() =>
        json({ cep: '78175-000', logradouro: '', bairro: '', localidade: 'Poconé', uf: 'MT', ibge: '5106505' }),
      );

      const result = await CepService.lookup('78175-000');

      expect(result).toEqual({
        ok: true,
        value: { cep: '78175000', street: '', neighborhood: '', city: 'Poconé', state: 'MT', ibge: '5106505' },
      });
    });

    it('rejects a malformed CEP without calling anyone', async () => {
      expect(await CepService.lookup('123')).toEqual({ ok: false, error: { kind: 'NOT_FOUND' } });
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe('cache', () => {
    it('serves a cached answer without calling the providers', async () => {
      mockedRedis.get.mockResolvedValue(JSON.stringify({ status: 'found', address: PAULISTA }));

      expect(await CepService.lookup('01310-100')).toEqual({ ok: true, value: PAULISTA });
      expect(mockedRedis.get).toHaveBeenCalledWith('cep:v1:01310100');
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('caches a found CEP for 30 days', async () => {
      fetchMock.mockImplementation(() => json(VIACEP_PAULISTA));

      await CepService.lookup('01310-100');

      expect(mockedRedis.set).toHaveBeenCalledWith(
        'cep:v1:01310100',
        JSON.stringify({ status: 'found', address: PAULISTA }),
        'EX',
        30 * 24 * 60 * 60,
      );
    });

    it('caches NOT_FOUND for 1 day', async () => {
      fetchMock.mockImplementation((url: string) =>
        url.includes('viacep') ? json({ erro: 'true' }) : json({}, 404),
      );

      await CepService.lookup('99999-999');

      expect(mockedRedis.set).toHaveBeenCalledWith(
        'cep:v1:99999999',
        JSON.stringify({ status: 'not_found' }),
        'EX',
        24 * 60 * 60,
      );
    });

    it('never caches UNAVAILABLE', async () => {
      fetchMock.mockImplementation(() => Promise.reject(new Error('network')));

      await CepService.lookup('01310-100');

      expect(mockedRedis.set).not.toHaveBeenCalled();
    });

    it('a Redis error falls through to the providers', async () => {
      mockedRedis.get.mockRejectedValue(new Error('redis down'));
      mockedRedis.set.mockRejectedValue(new Error('redis down'));
      fetchMock.mockImplementation(() => json(VIACEP_PAULISTA));

      expect(await CepService.lookup('01310-100')).toEqual({ ok: true, value: PAULISTA });
    });
  });

  describe('MOCK_CEP_LOOKUP fixtures (test tier)', () => {
    beforeEach(() => {
      process.env.APP_ENV = 'test';
      process.env.MOCK_CEP_LOOKUP = '1';
    });

    afterEach(() => {
      process.env.APP_ENV = originalEnv.APP_ENV;
    });

    it.each([
      ['01310-100', { ok: true, value: PAULISTA }],
      ['78175-000', { ok: true, value: { cep: '78175000', street: '', neighborhood: '', city: 'Poconé', state: 'MT', ibge: '5106505' } }],
      ['99999-999', { ok: false, error: { kind: 'NOT_FOUND' } }],
      ['00000-001', { ok: false, error: { kind: 'UNAVAILABLE' } }],
      // Any other CEP is "unavailable", so pre-existing fixtures with made-up
      // addresses keep saving after the format checks.
      ['02002-000', { ok: false, error: { kind: 'UNAVAILABLE' } }],
    ])('%s answers from the fixtures', async (cep, expected) => {
      expect(await CepService.lookup(cep)).toEqual(expected);
    });

    it('never touches the network or the cache', async () => {
      await CepService.lookup('01310-100');
      expect(fetchMock).not.toHaveBeenCalled();
      expect(mockedRedis.get).not.toHaveBeenCalled();
      expect(mockedRedis.set).not.toHaveBeenCalled();
    });
  });
});
