"use client";

import { useCallback, useEffect, useRef } from 'react';
import { useWatch, type FieldValues, type Path, type PathValue, type UseFormReturn } from 'react-hook-form';
import { normalizePlace } from '@/lib/normalizePlace';
import { useCepLookup, type CepLookupStatus } from './useCepLookup';

export interface CepFieldNames {
  cep: string;
  street: string;
  number: string;
  neighborhood: string;
  city: string;
  state: string;
}

const DEFAULT_NAMES: CepFieldNames = {
  cep: 'cep',
  street: 'street',
  number: 'number',
  neighborhood: 'neighborhood',
  city: 'city',
  state: 'state',
};

export const CEP_NOT_FOUND_MESSAGE = 'CEP não encontrado. Confira os números.';

const HINTS: Partial<Record<CepLookupStatus, string>> = {
  loading: 'Buscando endereço…',
  unavailable: 'Não conseguimos buscar o CEP agora. Preencha o endereço manualmente.',
};

const digits = (value: unknown) => String(value ?? '').replace(/\D/g, '');

export interface CepAutofill {
  status: CepLookupStatus;
  hint: string | null;
  // Bloqueia envio enquanto o CEP atual for comprovadamente inexistente
  guardSubmit: <A extends unknown[]>(handler: (...args: A) => unknown) => (...args: A) => unknown;
}

/**
 * Sugere endereço a partir do CEP sem travar edição.
 * Ao editar um endereço salvo já completo apenas verifica sem sobrescrever; quando só o CEP chega (ex.: do carrinho), preenche como se fosse digitado.
 */
export function useCepAutofill<T extends FieldValues, C, TT extends FieldValues>(
  form: UseFormReturn<T, C, TT>,
  names: CepFieldNames = DEFAULT_NAMES,
): CepAutofill {
  const { status, lookup, reset } = useCepLookup();
  const cep = useWatch({ control: form.control, name: names.cep as Path<T> });
  const lastLooked = useRef<string | null>(null);
  const firstRun = useRef(true);
  // Fixa names em ref porque o objeto não é referencialmente estável entre renders
  const fields = useRef(names);

  const set = useCallback(
    (name: string, value: string, shouldValidate = true) =>
      form.setValue(name as Path<T>, value as PathValue<T, Path<T>>, { shouldDirty: true, shouldValidate }),
    [form],
  );
  // Registra valores preenchidos automaticamente para sobrescrever apenas o que veio da busca anterior, preservando edição manual
  const autofilled = useRef<Record<string, string>>({});
  // Só bloqueia o envio quando o not found veio de um CEP digitado pelo comprador
  const notFoundBlocks = useRef(false);

  useEffect(() => {
    const n = fields.current;
    const value = digits(cep);
    const isFirstRun = firstRun.current;
    firstRun.current = false;

    if (value.length !== 8) {
      if (lastLooked.current !== null) {
        lastLooked.current = null;
        reset();
        form.clearErrors(n.cep as Path<T>);
      }
      return;
    }
    if (value === lastLooked.current) return;
    lastLooked.current = value;

    // Endereço já completo (edição) apenas verifica; CEP isolado (vindo do carrinho) preenche os campos
    const initial = form.getValues();
    const verifyOnly = isFirstRun && Boolean(initial[n.city]) && Boolean(initial[n.state]);

    notFoundBlocks.current = false;
    void lookup(String(cep)).then((outcome) => {
      if (!outcome) return;
      if (outcome.status === 'not_found') {
        // CEP salvo não encontrado não bloqueia outras edições porque o servidor só revalida CEP/cidade/UF alterados
        if (verifyOnly) return;
        notFoundBlocks.current = true;
        form.setError(n.cep as Path<T>, { type: 'cep', message: CEP_NOT_FOUND_MESSAGE });
        return;
      }
      form.clearErrors(n.cep as Path<T>);
      if (outcome.status !== 'found') return;

      const { address } = outcome;
      if (verifyOnly) {
        const values = form.getValues();
        const savedState = String(values[n.state] ?? '');
        const matches =
          normalizePlace(String(values[n.city] ?? '')) === normalizePlace(address.city) &&
          savedState.toUpperCase() === address.state;
        // Normaliza UFs antigas em minúscula ("sp" -> "SP") para bater com o seletor
        if (matches && savedState !== address.state) set(n.state, address.state);
        return;
      }

      // CEP genérico de cidade vem sem rua/bairro: preserva o que o comprador digitou e limpa só valores preenchidos pela busca anterior
      for (const [name, found] of [[n.street, address.street], [n.neighborhood, address.neighborhood]]) {
        if (found) {
          set(name, found);
          autofilled.current[name] = found;
        } else if (autofilled.current[name] && form.getValues()[name] === autofilled.current[name]) {
          set(name, '', false);
          delete autofilled.current[name];
        }
      }
      set(n.city, address.city);
      set(n.state, address.state);
      if (!isFirstRun) form.setFocus(n.number as Path<T>);
    });
  }, [cep, form, lookup, reset, set]);

  // Reaplica o erro de CEP inexistente após cada tentativa porque o schema do submit sobrescreve todos os erros do formulário
  const { submitCount } = form.formState;
  useEffect(() => {
    if (submitCount > 0 && status === 'not_found' && notFoundBlocks.current) {
      form.setError(fields.current.cep as Path<T>, { type: 'cep', message: CEP_NOT_FOUND_MESSAGE });
    }
  }, [submitCount, status, form]);

  const guardSubmit = useCallback<CepAutofill['guardSubmit']>(
    (handler) =>
      (...args) => {
        if (status === 'not_found' && notFoundBlocks.current) {
          form.setError(fields.current.cep as Path<T>, { type: 'cep', message: CEP_NOT_FOUND_MESSAGE });
          form.setFocus(fields.current.cep as Path<T>);
          return;
        }
        return handler(...args);
      },
    [form, status],
  );

  return { status, hint: HINTS[status] ?? null, guardSubmit };
}
