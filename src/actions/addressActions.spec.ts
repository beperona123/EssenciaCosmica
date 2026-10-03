/**
 * `lookupCepAction` — the forms' way into `CepService` (`address-cep-autofill`
 * D1–D2). `jest.setup.ts` auto-mocks this module for component tests, so it's
 * undone here.
 */

jest.unmock('@/actions/addressActions');

import { RateLimitError } from '@/lib/errors';
import { lookupCepAction } from './addressActions';

const mockHeaders = new Headers({ 'x-forwarded-for': '203.0.113.7' });
jest.mock('next/headers', () => ({
  headers: jest.fn(() => Promise.resolve(mockHeaders)),
}));
jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }));
jest.mock('./authActions', () => ({ getUserAction: jest.fn() }));
jest.mock('@/services/address.service', () => ({ AddressService: {} }));

const mockCheck = jest.fn();
jest.mock('@/lib/rateLimiter', () => ({
  RateLimiter: { check: (...args: unknown[]) => mockCheck(...args) },
}));

const mockLookup = jest.fn();
jest.mock('@/services/address/cep.service', () => ({
  CepService: { lookup: (...args: unknown[]) => mockLookup(...args) },
}));

const PAULISTA = { cep: '01310100', street: 'Avenida Paulista', neighborhood: 'Bela Vista', city: 'São Paulo', state: 'SP' };

describe('lookupCepAction', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCheck.mockResolvedValue(undefined);
  });

  it('rejects a malformed CEP before any lookup', async () => {
    expect(await lookupCepAction('1234')).toEqual({ status: 'invalid' });
    expect(mockLookup).not.toHaveBeenCalled();
    expect(mockCheck).not.toHaveBeenCalled();
  });

  it('rate-limits per client IP, 60 lookups a minute', async () => {
    mockLookup.mockResolvedValue({ ok: true, value: PAULISTA });

    await lookupCepAction('01310-100');

    expect(mockCheck).toHaveBeenCalledWith(
      expect.objectContaining({ prefix: 'cep_lookup', ip: '203.0.113.7', ipLimit: 60, windowSeconds: 60 }),
    );
  });

  it('also caps lookups store-wide, since the client IP comes from a header a script can vary', async () => {
    mockLookup.mockResolvedValue({ ok: true, value: PAULISTA });

    await lookupCepAction('01310-100');

    expect(mockCheck).toHaveBeenCalledWith(
      expect.objectContaining({ prefix: 'cep_lookup', identifier: 'all', identifierLimit: 300, windowSeconds: 60 }),
    );
  });

  it('answers rate_limited instead of throwing when the limit is hit', async () => {
    mockCheck.mockRejectedValue(new RateLimitError());

    expect(await lookupCepAction('01310-100')).toEqual({ status: 'rate_limited' });
    expect(mockLookup).not.toHaveBeenCalled();
  });

  it('maps a found CEP', async () => {
    mockLookup.mockResolvedValue({ ok: true, value: PAULISTA });
    expect(await lookupCepAction('01310-100')).toEqual({ status: 'found', address: PAULISTA });
    expect(mockLookup).toHaveBeenCalledWith('01310-100');
  });

  it('maps NOT_FOUND and UNAVAILABLE', async () => {
    mockLookup.mockResolvedValueOnce({ ok: false, error: { kind: 'NOT_FOUND' } });
    expect(await lookupCepAction('99999-999')).toEqual({ status: 'not_found' });

    mockLookup.mockResolvedValueOnce({ ok: false, error: { kind: 'UNAVAILABLE' } });
    expect(await lookupCepAction('00000-001')).toEqual({ status: 'unavailable' });
  });

  it('accepts the unmasked 8-digit CEP too', async () => {
    mockLookup.mockResolvedValue({ ok: true, value: PAULISTA });
    expect(await lookupCepAction('01310100')).toEqual({ status: 'found', address: PAULISTA });
  });
});
