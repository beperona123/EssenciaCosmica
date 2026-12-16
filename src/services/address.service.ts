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
   * Rejeita CEP inexistente ou com UF divergente; divergência de cidade é apenas logada porque bases de CEP podem estar desatualizadas.
   * Quando o lookup está indisponível, aceita o endereço sem bloquear a compra.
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
    if (normalizePlace(result.value.city) !== normalizePlace(address.city)) {
      logWarn('AddressService', 'City differs from the CEP lookup; accepted as the buyer typed it.');
    }
    return { ibge: normalizeIbge(result.value.ibge) };
  }

  static async getUserAddresses(userId: string): Promise<CustomerAddress[]> {
    // Ordena em memória (máx. 6 endereços) porque db.orm não ordena colunas booleanas
    const addresses = await db.orm.public.Address.where({ userId }).all();
    return [...addresses]
      .sort((a, b) => Number(b.isMain) - Number(a.isMain))
      .map((row) => toCustomerAddress(row as unknown as Record<string, unknown>));
  }

  static async createAddress(userId: string, data: CreateAddressDTO) {
    // Lookup externo de CEP fica fora da transação para não segurar row lock durante I/O de rede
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

  // Serializa mutações de endereço via FOR UPDATE na linha do User (limite de 6 e único principal, respaldado por Address_userId_main_key)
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

    // Revalida CEP apenas se CEP, cidade ou UF mudaram porque o formulário envia todos os campos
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

    const changes = Object.fromEntries(
      Object.entries({ ...data, ...(resolvedIbge !== undefined ? { ibge: resolvedIbge } : {}) }).filter(([, value]) => value !== undefined),
    ) as Partial<CreateAddressDTO> & { ibge?: string | null };
    // update({}) não executa query e retorna null, então devolve o registro atual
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
