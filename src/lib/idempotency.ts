import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/prisma/db';
import { ConflictError, ValidationError } from '@/lib/errors';
import { isUniqueViolation } from '@/lib/isUniqueViolation';

export const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

const CLIENT_SCOPE = 'api';
const uuidSchema = z.string().uuid();

// Ordena chaves para payloads semanticamente iguais gerarem o mesmo hash independente da ordem no JSON
export function canonicalizeJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalizeJson(item)).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalizeJson(v)}`).join(',')}}`;
}

export function hashIdempotencyRequest(endpoint: string, fingerprint: unknown): string {
  return crypto
    .createHash('sha256')
    .update(`${endpoint}:${canonicalizeJson(fingerprint)}`)
    .digest('hex');
}

async function deleteKeyById(id: string): Promise<void> {
  const plan = db.raw.sql`
    DELETE FROM "IdempotencyKey"
    WHERE "id" = ${id}
  `
    .affectedCount()
    .build();
  await db.runtime().execute(plan);
}

async function purgeExpiredKeys(): Promise<void> {
  const plan = db.raw.sql`
    DELETE FROM "IdempotencyKey"
    WHERE "expiresAt" <= NOW()
  `
    .affectedCount()
    .build();
  await db.runtime().execute(plan);
}

/**
 * Aplica semântica de `Idempotency-Key` (UUID opcional por `(userId, key)`):
 * repete respostas `COMPLETED` com `Idempotency-Replayed: true`, retorna 409 em `IN_PROGRESS` ou reuso com payload diferente,
 * e remove o registro `IN_PROGRESS` em erros/non-2xx para liberar retentativa.
 */
export async function withIdempotency(
  req: NextRequest,
  userId: string,
  endpoint: string,
  fingerprint: unknown,
  handler: () => Promise<NextResponse>,
  ttlMs: number = IDEMPOTENCY_TTL_MS,
): Promise<NextResponse> {
  const rawKey = req.headers.get('idempotency-key');
  if (rawKey === null) {
    return handler();
  }

  const key = rawKey.trim();
  const parsedKey = uuidSchema.safeParse(key);
  if (!parsedKey.success) {
    throw new ValidationError('Cabeçalho Idempotency-Key inválido.');
  }

  const requestHash = hashIdempotencyRequest(endpoint, fingerprint);

  // Expurgo sob demanda evita acúmulo e permite reutilizar chaves expiradas como novas
  await purgeExpiredKeys();

  let rowId: string | null = null;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const now = new Date();
      const created = await db.orm.public.IdempotencyKey.create({
        id: crypto.randomUUID(),
        userId,
        scope: CLIENT_SCOPE,
        key: parsedKey.data,
        requestHash,
        state: 'IN_PROGRESS',
        responseStatus: null,
        responseBody: null,
        createdAt: now,
        expiresAt: new Date(now.getTime() + ttlMs),
      });
      rowId = created.id;
      break;
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
    }

    const existing = await db.orm.public.IdempotencyKey.where({
      userId,
      scope: CLIENT_SCOPE,
      key: parsedKey.data,
    }).first();

    if (!existing) {
      // Tentativa concorrente falhou e liberou o registro; retenta o claim
      continue;
    }

    if (new Date(existing.expiresAt).getTime() <= Date.now()) {
      await deleteKeyById(existing.id);
      continue;
    }

    if (existing.requestHash !== requestHash) {
      throw new ConflictError(
        'Chave de idempotência já utilizada com outro conteúdo.',
        'IDEMPOTENCY_KEY_REUSED',
      );
    }

    if (existing.state === 'IN_PROGRESS') {
      return NextResponse.json(
        {
          error: 'Requisição já está em processamento. Tente novamente em instantes.',
          code: 'IDEMPOTENCY_IN_PROGRESS',
        },
        {
          status: 409,
          headers: {
            'Retry-After': '2',
            'Cache-Control': 'private, no-store',
          },
        },
      );
    }

    return NextResponse.json(existing.responseBody, {
      status: existing.responseStatus ?? 200,
      headers: {
        'Idempotency-Replayed': 'true',
        'Cache-Control': 'private, no-store',
      },
    });
  }

  if (!rowId) {
    return NextResponse.json(
      {
        error: 'Requisição já está em processamento. Tente novamente em instantes.',
        code: 'IDEMPOTENCY_IN_PROGRESS',
      },
      {
        status: 409,
        headers: {
          'Retry-After': '2',
          'Cache-Control': 'private, no-store',
        },
      },
    );
  }

  let response: NextResponse;
  try {
    response = await handler();
  } catch (error) {
    await deleteKeyById(rowId);
    throw error;
  }

  if (response.status >= 200 && response.status < 300) {
    const responseBody = await response.clone().json().catch(() => null);
    await db.orm.public.IdempotencyKey.where({ id: rowId }).update({
      state: 'COMPLETED',
      responseStatus: response.status,
      responseBody,
    });
  } else {
    await deleteKeyById(rowId);
  }

  return response;
}
