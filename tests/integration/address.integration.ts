import crypto from 'crypto';
import { AddressService } from '@/services/address.service';
import { db } from '@/prisma/db';
import { ConflictError } from '@/lib/errors';

describe('AddressService Integration', () => {
  let userId: string;

  beforeEach(async () => {
    await db.runtime().execute(db.sql.public.Address.delete().build());
    await db.runtime().execute(db.sql.public.User.delete().build());

    const user = await db.orm.public.User.create({
      id: crypto.randomUUID(),
      name: 'Address User',
      email: 'address@test.com',
      phone: '11999999999',
      cpf: Math.floor(Math.random() * 100000000000).toString().padStart(11, '0'),
      updatedAt: new Date(),
    });
    userId = user.id;
  });

  describe('createAddress', () => {
    it('should create an address and set as main if it is the first', async () => {
      const address = await AddressService.createAddress(userId, {
        cep: '01001-000', street: 'A', number: '1', district: 'B', city: 'C', state: 'D'
      });
      expect(address.isMain).toBe(true);
    });

    it('should not allow more than 6 addresses', async () => {
      for (let i = 0; i < 6; i++) {
        await AddressService.createAddress(userId, {
          cep: '01001-000', street: 'A', number: '1', district: 'B', city: 'C', state: 'D'
        });
      }

      await expect(
        AddressService.createAddress(userId, {
          cep: '01001-000', street: 'A', number: '1', district: 'B', city: 'C', state: 'D'
        })
      ).rejects.toThrow(ConflictError);
    });
  });

  describe('deleteAddress', () => {
    it('should not allow deleting the main address', async () => {
      const address = await AddressService.createAddress(userId, {
        cep: '01001-000', street: 'A', number: '1', district: 'B', city: 'C', state: 'D'
      });
      
      await expect(AddressService.deleteAddress(userId, address.id)).rejects.toThrow(ConflictError);
    });

    it('should delete non-main address', async () => {
      await AddressService.createAddress(userId, {
        cep: '01001-000', street: 'A', number: '1', district: 'B', city: 'C', state: 'D'
      });
      
      const secondAddress = await AddressService.createAddress(userId, {
        cep: '02002-000', street: 'E', number: '2', district: 'F', city: 'G', state: 'H', isMain: false
      });
      
      await AddressService.deleteAddress(userId, secondAddress.id);
      const dbAddr = await db.orm.public.Address.where({ id: secondAddress.id }).first();
      expect(dbAddr).toBeNull();
    });
  });

  describe('getUserAddresses', () => {
    it('returns each address with only customer fields (no userId), main address first', async () => {
      const first = await AddressService.createAddress(userId, {
        cep: '01001-000', street: 'A', number: '1', district: 'B', city: 'C', state: 'SP', isMain: false,
      });
      const second = await AddressService.createAddress(userId, {
        cep: '02002-000', street: 'E', number: '2', complement: 'Bloco 2', district: 'F', city: 'G', state: 'SP', isMain: true,
      });

      const list = await AddressService.getUserAddresses(userId);
      expect(list.map((a) => a.id)).toEqual([second.id, first.id]);
      for (const addr of list) {
        expect(Object.keys(addr).sort()).toEqual([
          'cep',
          'city',
          'complement',
          'district',
          'id',
          'isMain',
          'number',
          'state',
          'street',
        ]);
        expect('userId' in addr).toBe(false);
      }
    });
  });
});
