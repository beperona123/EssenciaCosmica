import crypto from 'crypto';
import { db } from '@/prisma/db';
import { NotFoundError, ConflictError } from '@/lib/errors';

export interface CreateAddressDTO {
  cep: string;
  street: string;
  number: string;
  complement?: string;
  district: string;
  city: string;
  state: string;
  isMain?: boolean;
}

export class AddressService {
  static async getUserAddresses(userId: string) {
    // Main address first. Boolean columns aren't orderable in `db.orm`, and a
    // user has at most 6 addresses, so this sorts in memory.
    const addresses = await db.orm.public.Address.where({ userId }).all();
    return [...addresses].sort((a, b) => Number(b.isMain) - Number(a.isMain));
  }

  static async createAddress(userId: string, data: CreateAddressDTO) {
    const { count: userAddresses } = await db.orm.public.Address.where({ userId })
      .aggregate((a) => ({ count: a.count() }));
    if (userAddresses >= 6) {
      throw new ConflictError('Limite máximo de 6 endereços atingido');
    }

    const isFirstAddress = userAddresses === 0;
    const shouldBeMain = isFirstAddress || Boolean(data.isMain);

    if (shouldBeMain) {
      // Remover o isMain de outros endereços
      await db.orm.public.Address.where({ userId, isMain: true }).updateAndCount({ isMain: false });
    }

    return db.orm.public.Address.create({
      id: crypto.randomUUID(),
      ...data,
      userId,
      isMain: shouldBeMain,
    });
  }

  static async updateAddress(userId: string, addressId: string, data: Partial<CreateAddressDTO>) {
    const address = await db.orm.public.Address.where({ id: addressId, userId }).first();

    if (!address) throw new NotFoundError('Endereço não encontrado');

    if (data.isMain && !address.isMain) {
      await db.orm.public.Address.where({ userId, isMain: true }).updateAndCount({ isMain: false });
    }

    // Only the fields actually sent change — an absent (undefined) field is left as is.
    const changes = Object.fromEntries(
      Object.entries(data).filter(([, value]) => value !== undefined),
    ) as Partial<CreateAddressDTO>;
    // `update({})` issues no statement and resolves to null; keep returning the address.
    if (Object.keys(changes).length === 0) return address;
    return db.orm.public.Address.where({ id: addressId }).update(changes);
  }

  static async deleteAddress(userId: string, addressId: string) {
    const address = await db.orm.public.Address.where({ id: addressId, userId }).first();

    if (!address) throw new NotFoundError('Endereço não encontrado');
    if (address.isMain) throw new ConflictError('Não é possível deletar o endereço principal');

    await db.orm.public.Address.where({ id: addressId }).delete();
  }
}
