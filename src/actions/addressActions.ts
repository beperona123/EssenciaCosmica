'use server';

import { AddressService, CreateAddressDTO } from '@/services/address.service';
import { getUserAction } from './authActions';
import { revalidatePath } from 'next/cache';

export async function getUserAddressesAction() {
  try {
    const user = await getUserAction() as any;
    if (!user || !user.userId) return { data: [] };
    
    const addresses = await AddressService.getUserAddresses(user.userId);
    return { data: addresses };
  } catch (error: any) {
    return { error: error.message };
  }
}

export async function createAddressAction(data: CreateAddressDTO) {
  try {
    const user = await getUserAction() as any;
    if (!user || !user.userId) throw new Error('Não autenticado');

    await AddressService.createAddress(user.userId, data);
    
    revalidatePath('/perfil');
    return { success: true };
  } catch (error: any) {
    return { error: error.message };
  }
}

export async function updateAddressAction(id: string, data: Partial<CreateAddressDTO>) {
  try {
    const user = await getUserAction() as any;
    if (!user || !user.userId) throw new Error('Não autenticado');

    await AddressService.updateAddress(user.userId, id, data);
    
    revalidatePath('/perfil');
    return { success: true };
  } catch (error: any) {
    return { error: error.message };
  }
}

export async function deleteAddressAction(id: string) {
  try {
    const user = await getUserAction() as any;
    if (!user || !user.userId) throw new Error('Não autenticado');

    await AddressService.deleteAddress(user.userId, id);
    
    revalidatePath('/perfil');
    return { success: true };
  } catch (error: any) {
    return { error: error.message };
  }
}
