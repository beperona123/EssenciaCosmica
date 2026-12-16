"use client";

import { useCallback, useRef, useState } from 'react';
import { lookupCepAction } from '@/actions/addressActions';
import type { CepAddress } from '@/services/address/cep.service';

export type CepLookupStatus = 'idle' | 'loading' | 'found' | 'not_found' | 'unavailable';

export type CepLookupOutcome =
  | { status: 'found'; address: CepAddress }
  | { status: 'not_found' }
  | { status: 'unavailable' };

// Busca de CEP desacoplada de react-hook-form; descarta respostas fora de ordem retornando null para chamadas obsoletas
export function useCepLookup() {
  const [state, setState] = useState<{ status: CepLookupStatus; address?: CepAddress }>({ status: 'idle' });
  const latest = useRef(0);

  const lookup = useCallback(async (cep: string): Promise<CepLookupOutcome | null> => {
    const id = ++latest.current;
    setState({ status: 'loading' });

    let outcome: CepLookupOutcome;
    try {
      const res = await lookupCepAction(cep);
      outcome =
        res.status === 'found' ? { status: 'found', address: res.address }
        : res.status === 'not_found' ? { status: 'not_found' }
        // Fallback para preenchimento manual em rate_limited ou inválido
        : { status: 'unavailable' };
    } catch (error) {
      // Mantém fallback para preenchimento manual em erro de rede
      console.warn('[useCepLookup] lookup failed:', error);
      outcome = { status: 'unavailable' };
    }

    if (id !== latest.current) return null;
    setState(outcome);
    return outcome;
  }, []);

  const reset = useCallback(() => {
    latest.current++;
    setState({ status: 'idle' });
  }, []);

  return { status: state.status, address: state.address, lookup, reset };
}
