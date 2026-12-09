jest.mock('next/server', () => {
  class MockNextResponse {
    status: number;
    body: unknown;
    headers: Headers;
    constructor(body?: unknown, init?: { status?: number; headers?: Headers }) {
      this.status = init?.status ?? 200;
      this.body = body;
      this.headers = new Headers(init?.headers);
    }
    static json(body: unknown, init?: { status?: number }) {
      return new MockNextResponse(body, init);
    }
  }
  return { NextResponse: MockNextResponse };
});

jest.mock('@prisma/orm-postgres/orm-client', () => ({
  or: jest.fn(),
}));

const mockInvalidateCatalog = jest.fn().mockResolvedValue(undefined);
jest.mock('@/lib/cache/catalogCache', () => ({
  invalidateCatalog: (...args: unknown[]) => mockInvalidateCatalog(...args),
}));

const mockProductCreate = jest.fn();
jest.mock('@/prisma/db', () => ({
  db: {
    orm: {
      public: {
        Product: {
          create: (...args: unknown[]) => mockProductCreate(...args),
          where: jest.fn(() => ({ all: jest.fn().mockResolvedValue([]) })),
        },
      },
    },
  },
}));

jest.mock('@/lib/adminGuard', () => ({
  requireAdmin: jest.fn().mockResolvedValue({ id: 'admin-1', role: 'admin' }),
}));

jest.mock('@/services/products/category.service', () => ({
  assertActiveCategory: jest.fn().mockResolvedValue({ ok: true, value: { id: 'cat-1', name: 'Óleo' } }),
}));

import { NextRequest } from 'next/server';
import { POST } from './route';

function makeRequest(body: unknown) {
  return {
    json: async () => body,
    headers: new Headers(),
    cookies: { get: () => undefined },
    nextUrl: new URL('http://localhost:3000/api/admin/products'),
  } as unknown as NextRequest;
}

const validProductBody = {
  name: 'Novo Produto',
  categoryId: 'c1111111-1111-1111-1111-111111111111',
  description: 'Descrição do produto',
  ingredients: 'Ingredientes naturais',
  volume: '50ml',
  netWeight: '50g',
  ritualGuidance: 'Guia do ritual',
  aromaNotesJson: [{ name: 'Nota', description: 'Desc' }],
  ritualPrePhrase: 'Frase inicial',
  ritualPhrase: 'Frase principal',
  ritualComplementaryText: 'Texto complementar',
  precautions: 'Manter longe do fogo',
  compositionInci: 'Aqua, Parfum',
  weightGrams: 100,
  heightMm: 100,
  widthMm: 50,
  lengthMm: 50,
  ncm: '33012990',
  cfop: '5102',
  originCode: 0,
  unidadeComercial: 'UN',
};

describe('POST /api/admin/products', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('creates product without tarotCard/fragrance', async () => {
    mockProductCreate.mockResolvedValueOnce({ id: 'prod-new', ...validProductBody, fragrance: null });

    const res = await POST(makeRequest(validProductBody));
    expect(res.status).toBe(201);
    expect(mockProductCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        fragrance: null,
        name: 'Novo Produto',
      }),
    );
    expect(mockProductCreate.mock.calls[0]?.[0]).not.toHaveProperty('tarotCard');
    expect((res as unknown as { body: { data: Record<string, unknown> } }).body.data).not.toHaveProperty('tarotCard');
    expect(mockInvalidateCatalog).toHaveBeenCalledTimes(1);
    expect(mockInvalidateCatalog).toHaveBeenCalledWith('prod-new');
  });

  it('does not call invalidateCatalog if validation fails', async () => {
    const res = await POST(makeRequest({ name: '' }));
    expect(res.status).toBe(400);
    expect(mockInvalidateCatalog).not.toHaveBeenCalled();
  });
});
