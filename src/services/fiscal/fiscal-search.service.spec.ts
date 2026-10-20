type Row = Record<string, unknown>;

/** Minimal SQL-`ILIKE`-pattern → RegExp, mirroring the escaping `likePattern()` produces. */
function likeToRegExp(pattern: string): RegExp {
  let re = '';
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '\\' && i + 1 < pattern.length) {
      re += pattern[++i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    } else if (c === '%') {
      re += '.*';
    } else if (c === '_') {
      re += '.';
    } else {
      re += c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }
  }
  return new RegExp(`^${re}$`, 'i');
}

/** A field proxy standing in for `db.orm`'s lambda-based predicate/order API — each accessed field answers `.eq`/`.ilike`/`.in`/`.gte`/`.lte`/`.isNull`/`.isNotNull` eagerly against `row`, and `.asc`/`.desc` for `orderBy`. */
function fieldProxy(row: Row) {
  return new Proxy(
    {},
    {
      get(_t, prop: string) {
        const value = row[prop];
        return {
          eq: (v: unknown) => value === v,
          in: (arr: unknown[]) => arr.includes(value),
          gte: (v: Date) => value != null && new Date(value as string).getTime() >= new Date(v).getTime(),
          lte: (v: Date) => value != null && new Date(value as string).getTime() <= new Date(v).getTime(),
          ilike: (pattern: string) => value != null && likeToRegExp(pattern).test(String(value)),
          isNull: () => value == null,
          isNotNull: () => value != null,
          asc: () => ({ field: prop, dir: 'asc' as const }),
          desc: () => ({ field: prop, dir: 'desc' as const }),
        };
      },
    },
  );
}

/** Fluent stand-in for a `db.orm.public.<Model>` collection, filtering/sorting/paginating an in-memory row array using `fieldProxy` above. */
class FakeCollection {
  private rows: Row[];
  private limitN: number | null = null;
  private offsetN = 0;
  private selected: string[] | null = null;

  constructor(rows: Row[]) {
    this.rows = [...rows];
  }

  where(predicate: unknown): this {
    this.rows =
      typeof predicate === 'function'
        ? this.rows.filter((r) => Boolean((predicate as (f: unknown) => unknown)(fieldProxy(r))))
        : this.rows.filter((r) =>
            Object.entries(predicate as Record<string, unknown>).every(([k, v]) => r[k] === v),
          );
    return this;
  }

  orderBy(fn: (f: unknown) => { field: string; dir: 'asc' | 'desc' }): this {
    const { field, dir } = fn(fieldProxy({}));
    this.rows.sort((a, b) => {
      const av = a[field] as string | number | Date | null;
      const bv = b[field] as string | number | Date | null;
      const cmp = av == null ? -1 : bv == null ? 1 : av > bv ? 1 : av < bv ? -1 : 0;
      return dir === 'desc' ? -cmp : cmp;
    });
    return this;
  }

  limit(n: number): this {
    this.limitN = n;
    return this;
  }

  offset(n: number): this {
    this.offsetN = n;
    return this;
  }

  select(...keys: string[]): this {
    this.selected = keys;
    return this;
  }

  async all(): Promise<Row[]> {
    let out = this.rows;
    if (this.offsetN) out = out.slice(this.offsetN);
    if (this.limitN != null) out = out.slice(0, this.limitN);
    if (this.selected) {
      const keys = this.selected;
      out = out.map((r) => Object.fromEntries(keys.map((k) => [k, r[k]])));
    }
    return out;
  }

  async aggregate<R>(fn: (a: { count: () => number }) => R): Promise<R> {
    return fn({ count: () => this.rows.length });
  }
}

const mockFiscalDocuments: Row[] = [];
const mockOrders: Row[] = [];
const mockUsers: Row[] = [];

const mockDb = {
  orm: {
    public: {
      FiscalDocument: {
        orderBy: (fn: (f: unknown) => { field: string; dir: 'asc' | 'desc' }) =>
          new FakeCollection(mockFiscalDocuments).orderBy(fn),
      },
      Order: { where: (p: unknown) => new FakeCollection(mockOrders).where(p) },
      User: { where: (p: unknown) => new FakeCollection(mockUsers).where(p) },
    },
  },
};
jest.mock('@/prisma/db', () => ({ db: mockDb }));
jest.mock('@prisma/orm-postgres/orm-client', () => ({
  and: (...args: boolean[]) => args.every(Boolean),
  or: (...args: boolean[]) => args.some(Boolean),
}));

import { FiscalSearchService } from './fiscal-search.service';

function resetFixtures() {
  mockFiscalDocuments.length = 0;
  mockOrders.length = 0;
  mockUsers.length = 0;

  mockUsers.push(
    { id: 'u1', name: 'Maria Silva', email: 'maria@example.com', cpf: '11122233344' },
    { id: 'u2', name: 'João Souza', email: 'joao@example.com', cpf: '55566677788' },
  );
  mockOrders.push({ id: 'o1', userId: 'u1' }, { id: 'o2', userId: 'u2' });
  mockFiscalDocuments.push(
    {
      id: 'd1',
      orderId: 'o1',
      numero: '1001',
      chave: 'CHAVE001',
      status: 'AUTHORIZED',
      xmlS3Key: null,
      danfeS3Key: null,
      xmlUrl: null,
      danfeUrl: null,
      authorizedAt: '2026-01-10T00:00:00.000Z',
      createdAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'd2',
      orderId: 'o2',
      numero: '1002',
      chave: 'CHAVE002',
      status: 'PENDING',
      xmlS3Key: null,
      danfeS3Key: null,
      xmlUrl: null,
      danfeUrl: null,
      authorizedAt: null,
      createdAt: '2026-02-05T00:00:00.000Z',
    },
    {
      id: 'd3',
      orderId: 'o1',
      numero: '1003',
      chave: 'CHAVE003',
      status: 'CANCELLED',
      xmlS3Key: null,
      danfeS3Key: null,
      xmlUrl: null,
      danfeUrl: null,
      authorizedAt: '2026-03-01T00:00:00.000Z',
      createdAt: '2026-02-20T00:00:00.000Z',
    },
  );
}

describe('FiscalSearchService.search', () => {
  beforeEach(resetFixtures);

  it('with no filters, returns every document, paginated', async () => {
    const result = await FiscalSearchService.search({ page: 1, limit: 2 });
    expect(result.total).toBe(3);
    expect(result.data.map((d) => d.id)).toEqual(['d3', 'd2']); // createdAt desc
  });

  it('filters by orderId', async () => {
    const result = await FiscalSearchService.search({ orderId: 'o1' });
    expect(result.data.map((d) => d.id).sort()).toEqual(['d1', 'd3']);
  });

  it('filters by customer name', async () => {
    const result = await FiscalSearchService.search({ customer: 'Maria' });
    expect(result.data.map((d) => d.id).sort()).toEqual(['d1', 'd3']);
    expect(result.data[0]!.customerName).toBe('Maria Silva');
  });

  it('filters by customer email', async () => {
    const result = await FiscalSearchService.search({ customer: 'joao@example.com' });
    expect(result.data.map((d) => d.id)).toEqual(['d2']);
    expect(result.data[0]!.customerEmail).toBe('joao@example.com');
  });

  it('filters by customer CPF', async () => {
    const result = await FiscalSearchService.search({ customer: '11122233344' });
    expect(result.data.map((d) => d.id).sort()).toEqual(['d1', 'd3']);
  });

  it('filters by customer CPF when typed masked (matches stored digits)', async () => {
    const result = await FiscalSearchService.search({ customer: '111.222.333-44' });
    expect(result.data.map((d) => d.id).sort()).toEqual(['d1', 'd3']);
  });

  it('filters by partial masked customer CPF', async () => {
    const result = await FiscalSearchService.search({ customer: '111.222' });
    expect(result.data.map((d) => d.id).sort()).toEqual(['d1', 'd3']);
  });

  it('returns nothing when no customer matches', async () => {
    const result = await FiscalSearchService.search({ customer: 'no-such-customer' });
    expect(result.data).toEqual([]);
    expect(result.total).toBe(0);
  });

  it('filters by numero', async () => {
    const result = await FiscalSearchService.search({ numero: '1002' });
    expect(result.data.map((d) => d.id)).toEqual(['d2']);
  });

  it('filters by chave', async () => {
    const result = await FiscalSearchService.search({ chave: 'CHAVE003' });
    expect(result.data.map((d) => d.id)).toEqual(['d3']);
  });

  it('filters by status', async () => {
    const result = await FiscalSearchService.search({ status: 'AUTHORIZED' });
    expect(result.data.map((d) => d.id)).toEqual(['d1']);
  });

  it('filters by date range on authorizedAt', async () => {
    const result = await FiscalSearchService.search({
      dateFrom: new Date('2026-01-05T00:00:00.000Z'),
      dateTo: new Date('2026-01-15T00:00:00.000Z'),
    });
    expect(result.data.map((d) => d.id)).toEqual(['d1']);
  });

  it('falls back to createdAt for a date-range filter on a document with no authorizedAt', async () => {
    const result = await FiscalSearchService.search({
      dateFrom: new Date('2026-02-01T00:00:00.000Z'),
      dateTo: new Date('2026-02-10T00:00:00.000Z'),
    });
    expect(result.data.map((d) => d.id)).toEqual(['d2']);
  });

  it('combines status and date range filters', async () => {
    const result = await FiscalSearchService.search({
      status: 'CANCELLED',
      dateFrom: new Date('2026-02-15T00:00:00.000Z'),
      dateTo: new Date('2026-03-05T00:00:00.000Z'),
    });
    expect(result.data.map((d) => d.id)).toEqual(['d3']);
  });
});
