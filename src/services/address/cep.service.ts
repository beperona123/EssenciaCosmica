import { redis } from '@/lib/redis';
import { isMockEnabled } from '@/lib/env';
import { ok, err, type Result } from '@/lib/result';
import { queryBrasilApi, queryViaCep, type CepAddress } from './cepProviders';
import { logError } from '@/lib/log';

export type { CepAddress };

// Consulta ViaCEP primeiro (responde not_found explicitamente) e BrasilAPI v2 como fallback, com cache em Redis

export type CepLookupError = { kind: 'NOT_FOUND' | 'UNAVAILABLE' };

type CachedAnswer = { status: 'found'; address: CepAddress } | { status: 'not_found' };

const FOUND_TTL_SECONDS = 30 * 24 * 60 * 60;
// TTL curto para not_found porque novos CEPs são publicados pelos Correios
const NOT_FOUND_TTL_SECONDS = 24 * 60 * 60;

const cacheKey = (cep: string) => `cep:v1:${cep}`;

// Respostas fixas em MOCK_CEP_LOOKUP (tier test); qualquer outro CEP retorna unavailable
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
    // Segue sem cache em falha do Redis, mas loga para não mascarar cache fora do ar
    logError('CepService', 'cache read failed; looking it up', error);
    return null;
  }
}

async function writeCache(cep: string, answer: CachedAnswer): Promise<void> {
  try {
    const ttl = answer.status === 'found' ? FOUND_TTL_SECONDS : NOT_FOUND_TTL_SECONDS;
    await redis.set(cacheKey(cep), JSON.stringify(answer), 'EX', ttl);
  } catch (error) {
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
