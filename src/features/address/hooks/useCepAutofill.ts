"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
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
  /** City and UF came from the CEP and can't be edited. */
  isLocked: boolean;
  /** Short status line for under the CEP field, when there's something to say. */
  hint: string | null;
  /** Wraps a submit handler: refuses while the CEP is known not to exist. */
  guardSubmit: <A extends unknown[]>(handler: (...args: A) => unknown) => (...args: A) => unknown;
}

/**
 * Fills an address form from its CEP (`address-cep-autofill` D5). When the
 * 8th digit lands it looks the CEP up, fills street, neighbourhood, city and
 * UF, locks city/UF and moves focus to the number. A complete address already
 * there when the form opens (editing a saved one) is only verified: city/UF
 * lock if they match, and nothing is overwritten. A CEP that arrives alone
 * (carried over from the cart) is filled in like a typed one.
 */
export function useCepAutofill<T extends FieldValues, C, TT extends FieldValues>(
  form: UseFormReturn<T, C, TT>,
  names: CepFieldNames = DEFAULT_NAMES,
): CepAutofill {
  const { status, lookup, reset } = useCepLookup();
  const [isLocked, setIsLocked] = useState(false);
  const cep = useWatch({ control: form.control, name: names.cep as Path<T> });
  const lastLooked = useRef<string | null>(null);
  const firstRun = useRef(true);
  // The form object is stable per form; the names object is not, so pin it.
  const fields = useRef(names);

  const set = useCallback(
    (name: string, value: string, shouldValidate = true) =>
      form.setValue(name as Path<T>, value as PathValue<T, Path<T>>, { shouldDirty: true, shouldValidate }),
    [form],
  );
  // What the last lookup wrote into street/neighbourhood, so a later lookup
  // can replace its own values without wiping what the buyer typed.
  const autofilled = useRef<Record<string, string>>({});
  // Whether the current "not found" came from a CEP the buyer entered — the
  // only kind that blocks saving.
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
        setIsLocked(false);
        form.clearErrors(n.cep as Path<T>);
      }
      return;
    }
    if (value === lastLooked.current) return;
    lastLooked.current = value;
    setIsLocked(false);

    // An address that arrives complete (editing a saved one) is only checked;
    // a CEP that arrives alone (from the cart's freight estimate) is filled in.
    const initial = form.getValues();
    const verifyOnly = isFirstRun && Boolean(initial[n.city]) && Boolean(initial[n.state]);

    notFoundBlocks.current = false;
    void lookup(String(cep)).then((outcome) => {
      if (!outcome) return;
      if (outcome.status === 'not_found') {
        // A saved CEP the providers no longer find doesn't block other edits:
        // the server only re-checks a CEP, city or UF that changes.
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
        // An old form allowed "sp": lock on the list's "SP", never on a value it rejects.
        if (matches && savedState !== address.state) set(n.state, address.state);
        setIsLocked(matches);
        return;
      }

      // A CEP covering a whole city has no street or neighbourhood: keep what
      // the buyer typed, and only clear what an earlier lookup filled in.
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
      setIsLocked(true);
      if (!isFirstRun) form.setFocus(n.number as Path<T>);
    });
  }, [cep, form, lookup, reset, set]);

  // A submit re-runs the schema, which replaces every error — including the
  // lookup's "not found", which no schema knows about. Put it back after each
  // attempt, valid or not.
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

  return { status, isLocked, hint: HINTS[status] ?? null, guardSubmit };
}
