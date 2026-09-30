const mockParseEnv = jest.fn();
jest.mock('@/lib/env', () => ({ parseEnv: () => mockParseEnv() }));

const mockSeedDevData = jest.fn();
jest.mock('@/prisma/seed/devSeed', () => ({ seedDevData: () => mockSeedDevData() }));

import { registerNode } from './instrumentation-node';

describe('registerNode — startup seeding policy (environment-tiers)', () => {
  beforeEach(() => {
    mockParseEnv.mockReset();
    mockSeedDevData
      .mockReset()
      .mockResolvedValue({ categories: 0, products: 0, packaging: 0, customers: 0, shippingRules: 0 });
  });

  it('dev startup seeds the demo data', async () => {
    mockParseEnv.mockReturnValue({ APP_ENV: 'dev' });

    await registerNode();

    expect(mockSeedDevData).toHaveBeenCalledTimes(1);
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
