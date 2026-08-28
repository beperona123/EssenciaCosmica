import { prisma } from '@/lib/prisma';
import { AuthorizationError, NotFoundError, ConflictError } from '@/lib/errors';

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
    return prisma.address.findMany({
      where: { userId },
      orderBy: { isMain: 'desc' },
    });
  }

  static async createAddress(userId: string, data: CreateAddressDTO) {
    const userAddresses = await prisma.address.count({ where: { userId } });
    if (userAddresses >= 6) {
      throw new ConflictError('Limite máximo de 6 endereços atingido');
    }

    const isFirstAddress = userAddresses === 0;
    const shouldBeMain = isFirstAddress || data.isMain;

    if (shouldBeMain) {
      // Remover o isMain de outros endereços
      await prisma.address.updateMany({
        where: { userId, isMain: true },
        data: { isMain: false },
      });
    }

    return prisma.address.create({
      data: {
        ...data,
        userId,
        isMain: shouldBeMain,
      }
    });
  }

  static async updateAddress(userId: string, addressId: string, data: Partial<CreateAddressDTO>) {
    const address = await prisma.address.findFirst({
      where: { id: addressId, userId }
    });

    if (!address) throw new NotFoundError('Endereço não encontrado');

    if (data.isMain && !address.isMain) {
      await prisma.address.updateMany({
        where: { userId, isMain: true },
        data: { isMain: false },
      });
    }

    return prisma.address.update({
      where: { id: addressId },
      data: {
        ...data,
      }
    });
  }

  static async deleteAddress(userId: string, addressId: string) {
    const address = await prisma.address.findFirst({
      where: { id: addressId, userId }
    });

    if (!address) throw new NotFoundError('Endereço não encontrado');
    if (address.isMain) throw new ConflictError('Não é possível deletar o endereço principal');

    await prisma.address.delete({ where: { id: addressId } });
  }
}
