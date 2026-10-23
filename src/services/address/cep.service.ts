import { redis } from '@/lib/redis';
import { isMockEnabled } from '@/lib/env';
import { ok, err, type Result } from '@/lib/result';
import { queryBrasilApi, queryViaCep, type CepAddress } from './cepProviders';
import { logError } from '@/lib/log';

export type { CepAddress };

/**
 * Looks a CEP up in the free public services (`address-cep-autofill` D1–D2,
 * D6): ViaCEP first — fast, and it says "not found" explicitly — then
 * BrasilAPI v2 (an aggregator) as fallback. Server-side only, cached in Redis.
 */

export type CepLookupError = { kind: 'NOT_FOUND' | 'UNAVAILABLE' };

type CachedAnswer = { status: 'found'; address: CepAddress } | { status: 'not_found' };

const FOUND_TTL_SECONDS = 30 * 24 * 60 * 60;
// New CEPs get published; don't hold a "not found" for long.
const NOT_FOUND_TTL_SECONDS = 24 * 60 * 60;

const cacheKey = (cep: string) => `cep:v1:${cep}`;

/** Test-tier answers (`MOCK_CEP_LOOKUP`); any other CEP is "unavailable". */
const FIXTURES: Record<string, CachedAnswer> = {
  '01310100': {
    status: 'found',
    address: { cep: '01310100', street: 'Avenida Paulista', neighborhood: 'Bela Vista', city: 'São Paulo', state: 'SP', ibge: '3550308' },
  },
  '78175000': {
    status: 'found',
    address: { cep: '78175000', street: '', neighborhood: '', city: 'Poconé', state: 'MT', ibge: '5106505' },
  },
  '99999999': { status: 'not_found' },
};

function fromAnswer(answer: CachedAnswer): Result<CepAddress, CepLookupError> {
  return answer.status === 'found' ? ok(answer.address) : err({ kind: 'NOT_FOUND' });
}

async function readCache(cep: string): Promise<CachedAnswer | null> {
  try {
    const raw = await redis.get(cacheKey(cep));
    return raw ? (JSON.parse(raw) as CachedAnswer) : null;
  } catch (error) {
    // The lookup still works without the cache; say so, or a dead cache goes unnoticed.
    logError('CepService', 'cache read failed; looking it up', error);
    return null;
  }
}

async function writeCache(cep: string, answer: CachedAnswer): Promise<void> {
  try {
    const ttl = answer.status === 'found' ? FOUND_TTL_SECONDS : NOT_FOUND_TTL_SECONDS;
    await redis.set(cacheKey(cep), JSON.stringify(answer), 'EX', ttl);
  } catch (error) {
    // A cache miss next time is fine, but not a silent one.
    logError('CepService', 'cache write failed', error);
  }
}

export class CepService {
  static async lookup(input: string): Promise<Result<CepAddress, CepLookupError>> {
    const cep = input.replace(/\D/g, '');
    if (cep.length !== 8) return err({ kind: 'NOT_FOUND' });

    if (isMockEnabled('MOCK_CEP_LOOKUP')) {
      const fixture = FIXTURES[cep];
      return fixture ? fromAnswer(fixture) : err({ kind: 'UNAVAILABLE' });
    }

    const cached = await readCache(cep);
    if (cached) return fromAnswer(cached);

    const first = await queryViaCep(cep);
    if (first.status === 'found') {
      await writeCache(cep, first);
      return ok(first.address);
    }

    const second = await queryBrasilApi(cep);
    if (second.status === 'found') {
      await writeCache(cep, second);
      return ok(second.address);
    }

    if (first.status === 'not_found') {
      await writeCache(cep, { status: 'not_found' });
      return err({ kind: 'NOT_FOUND' });
    }
    return err({ kind: 'UNAVAILABLE' });
  }
}
