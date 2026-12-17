import { ExternalServiceError, InfrastructureError } from '@/lib/errors';
import { DadosJahService, __resetDadosJahTokenCacheForTests } from './dados-jah.service';
import {
  dadosJahCancelResultSchema,
  dadosJahConsultResponseSchema,
  dadosJahEmitResultSchema,
} from './dados-jah.schema';

const originalFetch = global.fetch;
const ENV = { ...process.env };

function loginResponse(expiresAt: string, accessToken = 'tok-1') {
  return {
    ok: true,
    json: async () => ({ data: { accessToken, expiresAt } }),
  };
}

function futureIso(ms = 10 * 60_000): string {
  return new Date(Date.now() + ms).toISOString();
}

describe('DadosJahService', () => {
  beforeEach(() => {
    process.env.DADOSJAH_EMAIL = 'ops@example.com';
    process.env.DADOSJAH_PASSWORD = 'secret';
    delete process.env.DADOSJAH_API_BASE;
    delete process.env.MOCK_DADOSJAH;
    global.fetch = jest.fn();
    __resetDadosJahTokenCacheForTests();
  });

  afterAll(() => {
    global.fetch = originalFetch;
    process.env = ENV;
  });

  it('throws InfrastructureError when DADOSJAH_EMAIL/DADOSJAH_PASSWORD are unset', async () => {
    delete process.env.DADOSJAH_EMAIL;
    await expect(DadosJahService.login()).rejects.toThrow(InfrastructureError);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('logs in against /auth/user/login with email+password and caches the token', async () => {
    (global.fetch as jest.Mock).mockResolvedValue(loginResponse(futureIso()));

    const result = await DadosJahService.login();

    expect(result.accessToken).toBe('tok-1');
    const [url, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(url).toBe('https://api-dfe.dadosjah.com.br/v1/auth/user/login');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ email: 'ops@example.com', password: 'secret' });
  });

  it('reuses the cached token on a subsequent call when not near expiry', async () => {
    (global.fetch as jest.Mock).mockResolvedValue(loginResponse(futureIso()));

    await DadosJahService.login();
    await DadosJahService.login();

    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('re-logs-in when the cached token is at/past expiry (within the safety margin)', async () => {
    (global.fetch as jest.Mock).mockResolvedValue(loginResponse(futureIso(1000)));

    await DadosJahService.login();
    await DadosJahService.login();

    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it('reads the base URL from DADOSJAH_API_BASE when set', async () => {
    process.env.DADOSJAH_API_BASE = 'https://sandbox.dadosjah.example/v1';
    (global.fetch as jest.Mock).mockResolvedValue(loginResponse(futureIso()));

    await DadosJahService.login();

    const [url] = (global.fetch as jest.Mock).mock.calls[0];
    expect(url).toBe('https://sandbox.dadosjah.example/v1/auth/user/login');
  });

  it('ignores DADOSJAH_API_BASE in production, using the documented host', async () => {
    const originalAppEnv = process.env.APP_ENV;
    process.env.APP_ENV = 'production';
    process.env.DADOSJAH_API_BASE = 'https://sandbox.dadosjah.example/v1';
    (global.fetch as jest.Mock).mockResolvedValue(loginResponse(futureIso()));

    try {
      await DadosJahService.login();
    } finally {
      process.env.APP_ENV = originalAppEnv;
    }

    const [url] = (global.fetch as jest.Mock).mock.calls[0];
    expect(url).toBe('https://api-dfe.dadosjah.com.br/v1/auth/user/login');
  });

  it('throws ExternalServiceError when the login network call fails', async () => {
    (global.fetch as jest.Mock).mockRejectedValue(new Error('network down'));
    await expect(DadosJahService.login()).rejects.toThrow(ExternalServiceError);
  });

  describe('authenticated calls', () => {
    function mockRoutes(routes: Record<string, unknown>) {
      (global.fetch as jest.Mock).mockImplementation((url: string) => {
        if (url.includes('/auth/user/login')) return Promise.resolve(loginResponse(futureIso()));
        for (const [match, body] of Object.entries(routes)) {
          if (url.includes(match)) return Promise.resolve({ ok: true, json: async () => ({ data: body }) });
        }
        throw new Error(`unexpected url in test mock: ${url}`);
      });
    }

    it('emit posts to /nfe?tpDanfe=... with the Bearer token', async () => {
      mockRoutes({ '/nfe?': { idBatch: 'batch-1' } });

      const result = await DadosJahService.emit({ async: true, NFe: [] });

      expect(result.idBatch).toBe('batch-1');
      const nfeCall = (global.fetch as jest.Mock).mock.calls.find(([url]: [string]) => url.includes('/nfe?'));
      expect(nfeCall[0]).toContain('tpDanfe=');
      expect(nfeCall[1].method).toBe('POST');
      expect(nfeCall[1].headers.Authorization).toBe('Bearer tok-1');
    });

    it('consult hits GET /nfe with idExternal + tpDanfe and returns a rejection body without throwing', async () => {
      mockRoutes({
        '/nfe?': {
          NFe: [{ idExternal: 'pedido-1', cStat: '204', xMotivo: 'Rejeição: duplicidade', chDfe: '' }],
        },
      });

      const result = await DadosJahService.consult({ idExternal: 'pedido-1' });

      expect(result.NFe[0].cStat).toBe('204');
      expect(result.NFe[0].chDfe).toBe('');
      const consultCall = (global.fetch as jest.Mock).mock.calls.find(([url]: [string]) => url.includes('/nfe?'));
      expect(consultCall[0]).toContain('idExternal=pedido-1');
      expect(consultCall[0]).toContain('tpDanfe=');
      expect(consultCall[1].method).toBe('GET');
    });

    it('cancel posts to /nfe/cancel with the Bearer token', async () => {
      mockRoutes({ '/nfe/cancel': { ok: true } });

      await DadosJahService.cancel({ events: [] });

      const cancelCall = (global.fetch as jest.Mock).mock.calls.find(([url]: [string]) => url.endsWith('/nfe/cancel'));
      expect(cancelCall[1].method).toBe('POST');
      expect(cancelCall[1].headers.Authorization).toBe('Bearer tok-1');
    });

    it('throws ExternalServiceError when an authenticated call network-fails', async () => {
      const netErr = new Error('network down');
      (global.fetch as jest.Mock).mockImplementation((url: string) => {
        if (url.includes('/auth/user/login')) return Promise.resolve(loginResponse(futureIso()));
        return Promise.reject(netErr);
      });

      const err = await DadosJahService.emit({ async: true, NFe: [] }).catch((e) => e);
      expect(err).toBeInstanceOf(ExternalServiceError);
      expect(err.provider).toEqual({
        provider: 'DadosJah',
        operation: 'emit',
        cause: netErr,
      });
    });

    it('captures status and body excerpt in error.provider when Dados Jah returns non-ok on emit', async () => {
      (global.fetch as jest.Mock).mockImplementation((url: string) => {
        if (url.includes('/auth/user/login')) return Promise.resolve(loginResponse(futureIso()));
        return Promise.resolve({
          ok: false,
          status: 422,
          text: async () => '{"codigo":215,"mensagem":"Rejeicao: Falha no schema XML"}',
        });
      });

      const err = await DadosJahService.emit({ async: true, NFe: [] }).catch((e) => e);
      expect(err).toBeInstanceOf(ExternalServiceError);
      expect(err.provider).toEqual({
        provider: 'DadosJah',
        operation: 'emit',
        status: 422,
        body: '{"codigo":215,"mensagem":"Rejeicao: Falha no schema XML"}',
      });
    });
  });

  describe('response contract (environment-tiers D5)', () => {
    function respondAfterLogin(data: unknown) {
      (global.fetch as jest.Mock).mockImplementation((url: string) => {
        if (url.includes('/auth/user/login')) return Promise.resolve(loginResponse(futureIso()));
        return Promise.resolve({ ok: true, json: async () => ({ data }) });
      });
    }

    it('an emit response without idBatch or NFe fails loudly as ExternalServiceError', async () => {
      respondAfterLogin({ batch: 'x' });
      await expect(DadosJahService.emit({ NFe: [] })).rejects.toThrow(ExternalServiceError);
    });

    it('accepts synchronous emit responses returning NFe[]', async () => {
      respondAfterLogin({
        NFe: [{ idExternal: 'pedido-1', cStat: '100', xMotivo: 'Autorizado o uso da NF-e', chDfe: '3526', nNF: '4', serie: '1' }],
      });
      const result = await DadosJahService.emit({ async: false, NFe: [] });
      expect(result.NFe?.[0]?.cStat).toBe('100');
    });

    it('a consult response whose NFe is not an array fails loudly', async () => {
      respondAfterLogin({ NFe: { idExternal: 'pedido-1' } });
      await expect(DadosJahService.consult({ idExternal: 'pedido-1' })).rejects.toThrow(ExternalServiceError);
    });

    it('a SEFAZ rejection with null fields is returned, not treated as a contract breach', async () => {
      respondAfterLogin({
        NFe: [{ idExternal: 'pedido-1', cStat: '539', xMotivo: 'Rejeição', nProt: null, chDfe: null, xml: null, pdf: null }],
      });

      const result = await DadosJahService.consult({ idExternal: 'pedido-1' });

      expect(result.NFe[0].cStat).toBe('539');
      expect(result.NFe[0].chDfe).toBeNull();
    });

    it('a consult NF-e without idExternal fails loudly', async () => {
      respondAfterLogin({ NFe: [{ cStat: '100' }] });
      await expect(DadosJahService.consult({ idExternal: 'pedido-1' })).rejects.toThrow(ExternalServiceError);
    });

    it('a login response with a non-string token fails loudly', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({
        ok: true,
        json: async () => ({ data: { accessToken: 42, expiresAt: futureIso() } }),
      });
      await expect(DadosJahService.login()).rejects.toThrow(ExternalServiceError);
    });

    it('every mock path satisfies the contract', async () => {
      process.env.MOCK_DADOSJAH = '1';

      const login = await DadosJahService.login();
      expect(login.accessToken).toBeTruthy();
      expect(dadosJahEmitResultSchema.safeParse(await DadosJahService.emit({ NFe: [{ idExternal: 'p' }] })).success).toBe(true);
      expect(dadosJahConsultResponseSchema.safeParse(await DadosJahService.consult({ idExternal: 'p' })).success).toBe(true);
      expect(dadosJahCancelResultSchema.safeParse(await DadosJahService.cancel({ events: [] })).success).toBe(true);
      expect(global.fetch).not.toHaveBeenCalled();
    });
  });

  describe('MOCK_DADOSJAH', () => {
    beforeEach(() => {
      process.env.MOCK_DADOSJAH = '1';
    });

    it('emits and consults with no network call, returning an authorized result', async () => {
      const emitResult = await DadosJahService.emit({ async: true, NFe: [{ idExternal: 'pedido-9' }] });
      expect(global.fetch).not.toHaveBeenCalled();
      expect(emitResult.idBatch).toBeTruthy();

      const consultResult = await DadosJahService.consult({ idExternal: 'pedido-9' });
      expect(global.fetch).not.toHaveBeenCalled();
      expect(consultResult.NFe[0].cStat).toBe('100');
      expect(consultResult.NFe[0].chDfe).toBeTruthy();

      const pdfBytes = Buffer.from(consultResult.NFe[0].pdf ?? '', 'base64').toString('latin1');
      expect(pdfBytes.startsWith('%PDF-1.4')).toBe(true);
      expect(pdfBytes.trimEnd().endsWith('%%EOF')).toBe(true);
      expect(pdfBytes).toContain('DANFE SIMULADA');
    });
  });
});
