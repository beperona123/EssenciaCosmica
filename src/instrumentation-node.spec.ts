const mockParseEnv = jest.fn();
const mockIsOfflineDemoEnabled = jest.fn(() => false);
const mockListActiveMocks = jest.fn<string[], []>(() => []);
jest.mock('@/lib/env', () => ({
  parseEnv: () => mockParseEnv(),
  isOfflineDemoEnabled: () => mockIsOfflineDemoEnabled(),
  listActiveMocks: () => mockListActiveMocks(),
}));

const mockSeedDevData = jest.fn();
jest.mock('@/prisma/seed/devSeed', () => ({ seedDevData: () => mockSeedDevData() }));

const mockInitServerMonitoring = jest.fn();
jest.mock('../sentry.server.config', () => ({ initServerMonitoring: () => mockInitServerMonitoring() }));

import { registerNode } from './instrumentation-node';

describe('registerNode — startup seeding policy (environment-tiers)', () => {
  beforeEach(() => {
    mockParseEnv.mockReset();
    mockIsOfflineDemoEnabled.mockReset().mockReturnValue(false);
    mockListActiveMocks.mockReset().mockReturnValue([]);
    mockInitServerMonitoring.mockReset().mockReturnValue(true);
    mockSeedDevData
      .mockReset()
      .mockResolvedValue({ categories: 0, products: 0, packaging: 0, customers: 0, shippingRules: 0 });
  });

  it('dev startup seeds the demo data', async () => {
    mockParseEnv.mockReturnValue({ APP_ENV: 'dev' });

    await registerNode();

    expect(mockSeedDevData).toHaveBeenCalledTimes(1);
  });

  it('dev startup with OFFLINE_DEMO=1 logs active mocks banner', async () => {
    mockParseEnv.mockReturnValue({ APP_ENV: 'dev' });
    mockIsOfflineDemoEnabled.mockReturnValue(true);
    mockListActiveMocks.mockReturnValue(['MOCK_ABACATEPAY', 'MOCK_DADOSJAH']);
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

    await registerNode();

    expect(warn.mock.calls.flat().join(' ')).toContain('OFFLINE_DEMO=1');
    expect(warn.mock.calls.flat().join(' ')).toContain('MOCK_ABACATEPAY, MOCK_DADOSJAH');
    warn.mockRestore();
  });

  it.each(['test', 'staging', 'production'])('%s never auto-seeds', async (tier) => {
    mockParseEnv.mockReturnValue({ APP_ENV: tier });

    await registerNode();

    expect(mockSeedDevData).not.toHaveBeenCalled();
  });

  it('an invalid configuration stops startup before any seeding', async () => {
    mockParseEnv.mockImplementation(() => {
      throw new Error('APP_ENV: obrigatório');
    });
    const exit = jest.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
    const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);

    await registerNode();

    expect(exit).toHaveBeenCalledWith(1);
    expect(mockSeedDevData).not.toHaveBeenCalled();
    exit.mockRestore();
    error.mockRestore();
  });

  it('a failed dev seed stops startup with a clear message (e.g. the DB is down or unmigrated)', async () => {
    mockParseEnv.mockReturnValue({ APP_ENV: 'dev' });
    mockSeedDevData.mockRejectedValue(new Error('db down'));
    const exit = jest.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
    const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);

    await registerNode();

    expect(exit).toHaveBeenCalledWith(1);
    expect(error.mock.calls.flat().join(' ')).toContain('db down');
    exit.mockRestore();
    error.mockRestore();
  });
});

describe('registerNode — error monitoring start (error-monitoring)', () => {
  beforeEach(() => {
    mockParseEnv.mockReset();
    mockIsOfflineDemoEnabled.mockReset().mockReturnValue(false);
    mockListActiveMocks.mockReset().mockReturnValue([]);
    mockInitServerMonitoring.mockReset().mockReturnValue(true);
    mockSeedDevData.mockReset().mockResolvedValue({});
  });

  it.each(['dev', 'test'])('%s never loads or starts the SDK', async (tier) => {
    mockParseEnv.mockReturnValue({ APP_ENV: tier });

    await registerNode();

    expect(mockInitServerMonitoring).not.toHaveBeenCalled();
  });

  it.each(['staging', 'production'])('%s starts it once, after the configuration was validated', async (tier) => {
    mockParseEnv.mockReturnValue({ APP_ENV: tier });

    await registerNode();

    expect(mockInitServerMonitoring).toHaveBeenCalledTimes(1);
  });

  it('an invalid configuration stops startup before the SDK starts', async () => {
    mockParseEnv.mockImplementation(() => {
      throw new Error('APP_ENV: obrigatório');
    });
    const exit = jest.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
    const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);

    await registerNode();

    expect(mockInitServerMonitoring).not.toHaveBeenCalled();
    exit.mockRestore();
    error.mockRestore();
  });

  it('boot survives an SDK that throws: the server keeps running and the log has no DSN', async () => {
    mockParseEnv.mockReturnValue({ APP_ENV: 'production' });
    mockInitServerMonitoring.mockImplementation(() => {
      throw new Error('bad dsn https://secretkey@example.test/1');
    });
    const exit = jest.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
    const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(registerNode()).resolves.toBeUndefined();

    expect(exit).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalled();
    expect(error.mock.calls.flat().join(' ')).not.toContain('secretkey');
    exit.mockRestore();
    error.mockRestore();
  });
});
