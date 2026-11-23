'use server';

import { AddressService, CreateAddressDTO } from '@/services/address.service';
import { getUserAction } from './authActions';
import { addressSchema, updateAddressSchema } from '@/schemas/address.schema';
import { AuthenticationError, RateLimitError } from '@/lib/errors';
import { validationErrorFromZod } from '@/lib/zodValidationError';
import { toActionError } from '@/lib/actionError';
import { reportError } from '@/lib/monitoring/reportError';
import { headers } from 'next/headers';
import { z } from 'zod';
import { getClientIp } from '@/lib/getClientIp';
import { RateLimiter } from '@/lib/rateLimiter';
import { CepService, type CepAddress } from '@/services/address/cep.service';

export async function getUserAddressesAction() {
  try {
    const user = await getUserAction();
    if (!user || !user.userId) return { data: [] };

    const addresses = await AddressService.getUserAddresses(user.userId);
    return { data: addresses };
  } catch (error) {
    return toActionError(error, 'getUserAddressesAction');
  }
}

export async function createAddressAction(data: CreateAddressDTO) {
  try {
    const user = await getUserAction();
    if (!user || !user.userId) throw new AuthenticationError('Não autenticado');

    const parseResult = addressSchema.safeParse(data);
    if (!parseResult.success) {
      throw validationErrorFromZod(parseResult.error);
    }
    const validatedData = parseResult.data;

    const created = await AddressService.createAddress(user.userId, validatedData);

    // A3: the checkout picker selects the address it just created.
    return { success: true, id: created.id };
  } catch (error) {
    return toActionError(error, 'createAddressAction');
  }
}

export async function updateAddressAction(id: string, data: Partial<CreateAddressDTO>) {
  try {
    const user = await getUserAction();
    if (!user || !user.userId) throw new AuthenticationError('Não autenticado');

    const parseResult = updateAddressSchema.safeParse(data);
    if (!parseResult.success) {
      throw validationErrorFromZod(parseResult.error);
    }
    const validatedData = parseResult.data;

    await AddressService.updateAddress(user.userId, id, validatedData);

    return { success: true };
  } catch (error) {
    return toActionError(error, 'updateAddressAction');
  }
}

export async function deleteAddressAction(id: string) {
  try {
    const user = await getUserAction();
    if (!user || !user.userId) throw new AuthenticationError('Não autenticado');

    await AddressService.deleteAddress(user.userId, id);

    return { success: true };
  } catch (error) {
    return toActionError(error, 'deleteAddressAction');
  }
}

const lookupCepSchema = z.string().regex(/^\d{5}-?\d{3}$/);

export type LookupCepResult =
  | { status: 'found'; address: CepAddress }
  | { status: 'not_found' }
  | { status: 'unavailable' }
  | { status: 'rate_limited' }
  | { status: 'invalid' };

/**
 * Looks a CEP up for an address form (`address-cep-autofill` D1–D2). No sign-in
 * needed — sign-up uses it — so it's rate-limited per client IP instead.
 */
export async function lookupCepAction(cep: string): Promise<LookupCepResult> {
  if (!lookupCepSchema.safeParse(cep).success) return { status: 'invalid' };

  try {
    await RateLimiter.check({
      prefix: 'cep_lookup',
      ip: getClientIp({ headers: await headers() }),
      ipLimit: 60,
      // The IP comes from a header a script can vary, so a store-wide cap
      // keeps the providers from throttling the server's own IP.
      identifier: 'all',
      identifierLimit: 300,
      windowSeconds: 60,
    });
  } catch (error) {
    if (error instanceof RateLimitError) return { status: 'rate_limited' };
    // Rethrown past `toActionError`, so it is reported here (once: the Next error handler sees the same object).
    reportError(error, { surface: 'action', where: 'lookupCepAction' });
    throw error;
  }

  const result = await CepService.lookup(cep);
  if (result.ok) return { status: 'found', address: result.value };
  return { status: result.error.kind === 'NOT_FOUND' ? 'not_found' : 'unavailable' };
}
