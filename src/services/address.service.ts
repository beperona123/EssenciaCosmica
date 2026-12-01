import crypto from 'crypto';
import { db } from '@/prisma/db';
import { NotFoundError, ConflictError, ValidationError } from '@/lib/errors';
import { CepService } from '@/services/address/cep.service';
import { normalizeIbge } from '@/services/address/resolveIbge';
import { normalizePlace } from '@/lib/normalizePlace';
import type { OwnedAddress } from '@/services/orders/orders.types';
import { logError, logWarn } from '@/lib/log';
import { stateName } from '@/lib/constants/brazilian-states';
import { isUniqueViolation } from '@/lib/isUniqueViolation';

type AddressTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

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

export type CustomerAddress = OwnedAddress & {
  readonly isMain: boolean;
};

function toCustomerAddress(row: Record<string, unknown>): CustomerAddress {
  return {
    id: row.id as string,
    cep: row.cep as string,
    street: row.street as string,
    number: row.number as string,
    complement: (row.complement as string | null) ?? null,
    district: row.district as string,
    city: row.city as string,
    state: row.state as string,
    isMain: Boolean(row.isMain),
  };
}

export class AddressService {
  /**
   * Refuses an address whose CEP doesn't exist or whose UF differs from the
   * CEP's (`address-cep-suggest-not-lock`); a differing city is only logged. Street and
   * neighbourhood aren't compared: whole-city CEPs have neither, and buyers
   * legitimately correct the neighbourhood. When the lookup is unavailable the
   * address is accepted — an outage must never block a purchase.
   */
  static async assertMatchesCep(address: { cep: string; city: string; state: string }): Promise<{ ibge: string | null }> {
    const result = await CepService.lookup(address.cep);
    if (!result.ok) {
      if (result.error.kind === 'NOT_FOUND') throw new ValidationError('CEP não encontrado.');
      logError('AddressService', 'CEP lookup unavailable; accepting the address unchecked.');
      return { ibge: null };
    }
    const cepState = result.value.state;
    if (cepState !== address.state.trim().toUpperCase()) {
      throw new ValidationError(
        `O estado não corresponde ao CEP. Este CEP é de ${cepState} — ${stateName(cepState)}.`,
      );
    }
    // `address-cep-suggest-not-lock`: CEP data can be stale (renamed towns,
    // districts reported as the city), so a corrected city is accepted.
    if (normalizePlace(result.value.city) !== normalizePlace(address.city)) {
      logWarn('AddressService', 'City differs from the CEP lookup; accepted as the buyer typed it.');
    }
    return { ibge: normalizeIbge(result.value.ibge) };
  }

  static async getUserAddresses(userId: string): Promise<CustomerAddress[]> {
    // Main address first. Boolean columns aren't orderable in `db.orm`, and a
    // user has at most 6 addresses, so this sorts in memory.
    const addresses = await db.orm.public.Address.where({ userId }).all();
    return [...addresses]
      .sort((a, b) => Number(b.isMain) - Number(a.isMain))
      .map((row) => toCustomerAddress(row as unknown as Record<string, unknown>));
  }

  static async createAddress(userId: string, data: CreateAddressDTO) {
    // The network CEP lookup stays outside the transaction: never hold a row lock across it.
    const cepMatch = await AddressService.assertMatchesCep(data);

    return AddressService.underUserLock(userId, async (tx) => {
      const { count: userAddresses } = await tx.orm.public.Address.where({ userId })
        .aggregate((a) => ({ count: a.count() }));
      if (userAddresses >= 6) {
        throw new ConflictError('Limite máximo de 6 endereços atingido');
      }

      const isFirstAddress = userAddresses === 0;
      const shouldBeMain = isFirstAddress || Boolean(data.isMain);

      if (shouldBeMain) {
        // Remover o isMain de outros endereços
        await tx.orm.public.Address.where({ userId, isMain: true }).updateAndCount({ isMain: false });
      }

      return tx.orm.public.Address.create({
        id: crypto.randomUUID(),
        ...data,
        ibge: cepMatch?.ibge ?? null,
        userId,
        isMain: shouldBeMain,
      });
    });
  }

  /**
   * fix-address-and-otp-races: every read-decide-write on a user's addresses (the
   * 6-address limit, the single main address) runs here, after locking the user
   * row, so two concurrent requests queue instead of both passing the check. The
   * partial unique index `Address_userId_main_key` backs the main-address rule.
   */
  private static async underUserLock<T>(userId: string, work: (tx: AddressTx) => Promise<T>): Promise<T> {
    try {
      return await db.transaction(async (tx) => {
        const lockUser = db.raw.sql`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`
          .returnsRow({ id: 'pg/text@1' })
          .build();
        for await (const _row of tx.query(lockUser)) { /* lock only */ }
        return work(tx);
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictError('Este endereço foi alterado em outra aba. Atualize a página e tente de novo.');
      }
      throw error;
    }
  }

  static async updateAddress(userId: string, addressId: string, data: Partial<CreateAddressDTO>) {
    const address = await db.orm.public.Address.where({ id: addressId, userId }).first();

    if (!address) throw new NotFoundError('Endereço não encontrado');

    // Re-check only when the CEP, city or UF actually changes — the forms send
    // every field on each save — against the merged result.
    const next = {
      cep: data.cep ?? address.cep,
      city: data.city ?? address.city,
      state: data.state ?? address.state,
    };
    let resolvedIbge: string | null | undefined;
    if (next.cep !== address.cep || next.city !== address.city || next.state !== address.state) {
      const cepMatch = await AddressService.assertMatchesCep(next);
      resolvedIbge = cepMatch?.ibge ?? null;
    }

    // Only the fields actually sent change — an absent (undefined) field is left as is.
    const changes = Object.fromEntries(
      Object.entries({ ...data, ...(resolvedIbge !== undefined ? { ibge: resolvedIbge } : {}) }).filter(([, value]) => value !== undefined),
    ) as Partial<CreateAddressDTO> & { ibge?: string | null };
    // `update({})` issues no statement and resolves to null; keep returning the address.
    if (Object.keys(changes).length === 0) return address;

    return AddressService.underUserLock(userId, async (tx) => {
      if (data.isMain) {
        await tx.orm.public.Address.where({ userId, isMain: true }).updateAndCount({ isMain: false });
      }
      const updated = await tx.orm.public.Address.where({ id: addressId, userId }).update(changes);
      if (!updated) throw new NotFoundError('Endereço não encontrado');
      return updated;
    });
  }

  static async deleteAddress(userId: string, addressId: string) {
    const address = await db.orm.public.Address.where({ id: addressId, userId }).first();

    if (!address) throw new NotFoundError('Endereço não encontrado');
    if (address.isMain) throw new ConflictError('Não é possível deletar o endereço principal');

    await db.orm.public.Address.where({ id: addressId }).delete();
  }
}
