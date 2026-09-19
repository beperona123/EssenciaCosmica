'use server';

import { AddressService, CreateAddressDTO } from '@/services/address.service';
import { getUserAction } from './authActions';
import { revalidatePath } from 'next/cache';
import { addressSchema, updateAddressSchema } from '@/schemas/address.schema';
import { ValidationError } from '@/lib/errors';

export async function getUserAddressesAction() {
  try {
    const user = await getUserAction();
    if (!user || !user.userId) return { data: [] };

    const addresses = await AddressService.getUserAddresses(user.userId);
    return { data: addresses };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

export async function createAddressAction(data: CreateAddressDTO) {
  try {
    const user = await getUserAction();
    if (!user || !user.userId) throw new Error('Não autenticado');

    const parseResult = addressSchema.safeParse(data);
    if (!parseResult.success) {
      const errorMessages = parseResult.error.issues.map((e) => e.message).join(', ');
      throw new ValidationError(errorMessages);
    }
    const validatedData = parseResult.data;

    await AddressService.createAddress(user.userId, validatedData);

    revalidatePath('/perfil');
    return { success: true };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

export async function updateAddressAction(id: string, data: Partial<CreateAddressDTO>) {
  try {
    const user = await getUserAction();
    if (!user || !user.userId) throw new Error('Não autenticado');

    const parseResult = updateAddressSchema.safeParse(data);
    if (!parseResult.success) {
      const errorMessages = parseResult.error.issues.map((e) => e.message).join(', ');
      throw new ValidationError(errorMessages);
    }
    const validatedData = parseResult.data;

    await AddressService.updateAddress(user.userId, id, validatedData);

    revalidatePath('/perfil');
    return { success: true };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

export async function deleteAddressAction(id: string) {
  try {
    const user = await getUserAction();
    if (!user || !user.userId) throw new Error('Não autenticado');

    await AddressService.deleteAddress(user.userId, id);

    revalidatePath('/perfil');
    return { success: true };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}
