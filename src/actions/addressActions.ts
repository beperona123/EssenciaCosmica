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

    // Retorna o id para o seletor do checkout selecionar o endereço recém-criado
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

// Aberta sem login para uso no cadastro, protegida por rate limit por IP e teto global
export async function lookupCepAction(cep: string): Promise<LookupCepResult> {
  if (!lookupCepSchema.safeParse(cep).success) return { status: 'invalid' };

  try {
    await RateLimiter.check({
      prefix: 'cep_lookup',
      ip: getClientIp({ headers: await headers() }),
      ipLimit: 60,
      // Teto global evita que variação do header de IP leve os provedores a bloquear o IP do servidor
      identifier: 'all',
      identifierLimit: 300,
      windowSeconds: 60,
    });
  } catch (error) {
    if (error instanceof RateLimitError) return { status: 'rate_limited' };
    // Reporta aqui antes de relançar porque esta action não passa por toActionError
    reportError(error, { surface: 'action', where: 'lookupCepAction' });
    throw error;
  }

  const result = await CepService.lookup(cep);
  if (result.ok) return { status: 'found', address: result.value };
  return { status: result.error.kind === 'NOT_FOUND' ? 'not_found' : 'unavailable' };
}
