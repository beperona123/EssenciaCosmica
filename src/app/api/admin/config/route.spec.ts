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

import { NextRequest } from 'next/server';
import { PATCH } from './route';
import { requireAdmin } from '@/lib/adminGuard';
import { update as updateStoreConfig } from '@/services/config/store-config.service';
import { invalidateCacheTag, CACHE_TAGS } from '@/lib/cache/tags';
import { revalidatePath } from 'next/cache';

jest.mock('@/lib/adminGuard', () => ({
  requireAdmin: jest.fn(),
}));

jest.mock('@/services/config/store-config.service', () => ({
  getStored: jest.fn(),
  update: jest.fn(),
}));

jest.mock('@/lib/cache/tags', () => ({
  CACHE_TAGS: { STORE_CONFIG: 'store-config' },
  invalidateCacheTag: jest.fn(),
}));

jest.mock('next/cache', () => ({
  revalidatePath: jest.fn(),
  revalidateTag: jest.fn(),
}));

function makeRequest(body: unknown) {
  return {
    json: async () => body,
    headers: new Headers(),
    cookies: { get: () => undefined },
    nextUrl: new URL('http://localhost:3000/api/admin/config'),
  } as unknown as NextRequest;
}

describe('PATCH /api/admin/config', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (requireAdmin as jest.Mock).mockResolvedValue({ id: 'admin-1', role: 'admin' });
    (updateStoreConfig as jest.Mock).mockResolvedValue({
      id: 'store',
      nomeFantasia: 'Novo Nome Fantasia',
    });
  });

  it('invalidates CACHE_TAGS.STORE_CONFIG and no longer calls revalidatePath', async () => {
    const res = await PATCH(makeRequest({ nomeFantasia: 'Novo Nome Fantasia' }));
    expect(res.status).toBe(200);

    expect(invalidateCacheTag).toHaveBeenCalledWith(CACHE_TAGS.STORE_CONFIG);
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
