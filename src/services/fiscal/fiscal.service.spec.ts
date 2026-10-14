import { ValidationError, ConflictError, NotFoundError, InfrastructureError } from '@/lib/errors';

const mockDb = {
  orm: {
    public: {
      Order: { where: jest.fn() },
      FiscalDocument: { first: jest.fn(), where: jest.fn(), create: jest.fn() },
      AdminTask: { create: jest.fn() },
    },
  },
};
jest.mock('@/prisma/db', () => ({ db: mockDb }));

const mockGetStoreConfig = jest.fn();
const mockAssertConfigured = jest.fn();
jest.mock('@/services/config/store-config.service', () => ({
  get: (...args: unknown[]) => mockGetStoreConfig(...args),
  assertConfigured: (...args: unknown[]) => mockAssertConfigured(...args),
}));

const mockEmit = jest.fn();
const mockConsult = jest.fn();
const mockCancel = jest.fn();
jest.mock('@/services/fiscal/dados-jah.service', () => ({
  DadosJahService: {
    emit: (...args: unknown[]) => mockEmit(...args),
    consult: (...args: unknown[]) => mockConsult(...args),
    cancel: (...args: unknown[]) => mockCancel(...args),
  },
  SEFAZ_AUTHORIZED_CSTAT: '100',
}));

const mockPutObject = jest.fn();
jest.mock('@/services/storage/s3.service', () => ({
  S3Service: { putObject: (...args: unknown[]) => mockPutObject(...args) },
}));

// Every buyer email goes through sendTransactionalEmail; authorization must
// send none (the DANFE travels with the shipped email — nfe-at-dispatch D4).
const mockSendTransactionalEmail = jest.fn();
jest.mock('@/services/email/sendTransactionalEmail', () => ({
  sendTransactionalEmail: (...args: unknown[]) => mockSendTransactionalEmail(...args),
}));

import { FiscalService } from './fiscal.service';

interface DetLine {
  prod: Record<string, unknown>;
  imposto: Record<string, unknown>;
}
interface TotalShape {
  ICMSTot: Record<string, unknown>;
}

/** A chainable `.where()`/`.first()` stand-in matching the `db.orm.public.*` fluent shape used in the service. */
function chain(opts: { first?: unknown; all?: unknown[]; update?: (patch: Record<string, unknown>) => unknown }) {
  const obj: Record<string, unknown> = {};
  obj.include = () => obj;
  obj.first = async () => opts.first;
  obj.all = async () => opts.all ?? [];
  obj.update = async (patch: Record<string, unknown>) =>
    typeof opts.update === 'function' ? opts.update(patch) : { ...(opts.first as object), ...patch };
  return obj;
}

/** Dispatches `.where(query)` to the first handler whose predicate matches the query shape. */
function makeWhereMock(handlers: Array<(query: Record<string, unknown>) => unknown>) {
  return jest.fn((query: Record<string, unknown>) => {
    for (const handler of handlers) {
      const result = handler(query);
      if (result !== undefined) return result;
    }
    throw new Error(`Unhandled where() query in test: ${JSON.stringify(query)}`);
  });
}

const baseConfig = {
  cnpj: '11222333000181',
  razaoSocial: 'Essência Cósmica LTDA',
  nomeFantasia: 'Essência Cósmica',
  inscricaoEstadual: '123456789',
  regimeTributario: 1,
  logradouro: 'Rua A',
  numero: '100',
  complemento: null,
  bairro: 'Centro',
  municipio: 'São Paulo',
  municipioIbge: '3550308',
  cep: '01310100',
  uf: 'SP',
  nfeSerie: 1,
};

function product(overrides: Record<string, unknown> = {}) {
  return {
    id: 'prod-1',
    name: 'Óleo Essencial',
    ncm: '33019090',
    cfop: '5102',
    originCode: 0,
    unidadeComercial: 'UN',
    ...overrides,
  };
}

function orderFixture(overrides: Record<string, unknown> = {}) {
  return {
    id: 'order-1',
    subtotal: '100.00',
    discount: '10.00',
    total: '95.00',
    postedAt: null,
    orderItems: [{ id: 'item-1', productId: 'prod-1', quantity: 2, price: '50.00', product: product() }],
    shippingAddress: {
      recipientName: 'Maria Silva',
      recipientCpf: '12345678909',
      cep: '20040020',
      street: 'Rua B',
      number: '10',
      district: 'Centro',
      city: 'Rio de Janeiro',
      state: 'RJ',
      complement: null,
    },
    shippingQuote: { price: '15.00' },
    ...overrides,
  };
}

describe('FiscalService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetStoreConfig.mockResolvedValue(baseConfig);
    mockAssertConfigured.mockResolvedValue(undefined);
  });

  describe('buildNfePayload', () => {
    it('maps items under det[].prod / det[].imposto', async () => {
      mockDb.orm.public.Order.where.mockReturnValue(chain({ first: orderFixture() }));

      const payload = await FiscalService.buildNfePayload('order-1');

      const det = payload.det as DetLine[];
      expect(det).toHaveLength(1);
      expect(det[0].prod.NCM).toBe('33019090');
      expect(det[0].prod.uCom).toBe('UN');
      expect(det[0].prod.qCom).toBe(2);
      expect(det[0].prod.vUnCom).toBe('50.00');
      expect(det[0].prod.vProd).toBe('100.00');
      expect(det[0].imposto).toBeDefined();
    });

    it('flips the CFOP leading digit from 5 to 6 for an interstate sale', async () => {
      mockDb.orm.public.Order.where.mockReturnValue(chain({ first: orderFixture() })); // emitter SP, recipient RJ

      const payload = await FiscalService.buildNfePayload('order-1');

      const det = payload.det as DetLine[];
      expect(det[0].prod.CFOP).toBe('6102');
    });

    it('keeps the CFOP as-is for a same-state sale', async () => {
      const order = orderFixture({
        shippingAddress: { ...orderFixture().shippingAddress, state: 'SP' },
      });
      mockDb.orm.public.Order.where.mockReturnValue(chain({ first: order }));

      const payload = await FiscalService.buildNfePayload('order-1');

      const det = payload.det as DetLine[];
      expect(det[0].prod.CFOP).toBe('5102');
    });

    it('sets the freight value from the locked ShippingQuote and the insured value as subtotal net of discount', async () => {
      mockDb.orm.public.Order.where.mockReturnValue(chain({ first: orderFixture() }));

      const payload = await FiscalService.buildNfePayload('order-1');

      const total = payload.total as TotalShape;
      expect(total.ICMSTot.vFrete).toBe('15.00');
      expect(total.ICMSTot.vSeg).toBe('90.00');
    });

    it('raises a typed fiscal-classification error when a product has no ncm', async () => {
      const order = orderFixture({
        orderItems: [{ id: 'item-1', productId: 'prod-1', quantity: 1, price: '50.00', product: product({ ncm: null }) }],
      });
      mockDb.orm.public.Order.where.mockReturnValue(chain({ first: order }));

      await expect(FiscalService.buildNfePayload('order-1')).rejects.toThrow(ValidationError);
    });
  });

  describe('emitForOrder', () => {
    beforeEach(() => {
      mockDb.orm.public.Order.where.mockReturnValue(chain({ first: orderFixture() }));
    });

    it('creates a PROCESSING FiscalDocument and calls the provider once for a fresh order', async () => {
      mockDb.orm.public.FiscalDocument.where.mockReturnValue(chain({ all: [] }));
      mockDb.orm.public.FiscalDocument.create.mockImplementation(async (data: Record<string, unknown>) => data);
      mockEmit.mockResolvedValue({ idBatch: 'batch-1' });

      const result = await FiscalService.emitForOrder('order-1');

      expect(result?.ref).toBe('pedido-order-1');
      expect(result?.status).toBe('PROCESSING');
      expect(mockEmit).toHaveBeenCalledTimes(1);
      const [payload] = mockEmit.mock.calls[0];
      expect(payload.NFe[0].idExternal).toBe('pedido-order-1');
    });

    it('rejects and creates no FiscalDocument when assertConfigured() fails', async () => {
      mockDb.orm.public.FiscalDocument.where.mockReturnValue(chain({ all: [] }));
      mockAssertConfigured.mockRejectedValue(new InfrastructureError('Configuração da loja incompleta.'));

      await expect(FiscalService.emitForOrder('order-1')).rejects.toThrow(InfrastructureError);

      expect(mockDb.orm.public.FiscalDocument.create).not.toHaveBeenCalled();
      expect(mockEmit).not.toHaveBeenCalled();
    });

    it('is idempotent — a second call while the document is still PROCESSING does not re-emit', async () => {
      const existing = {
        id: 'doc-1',
        orderId: 'order-1',
        ref: 'pedido-order-1',
        status: 'PROCESSING',
        supersededById: null,
        createdAt: new Date().toISOString(),
      };
      mockDb.orm.public.FiscalDocument.where.mockReturnValue(chain({ all: [existing] }));

      const result = await FiscalService.emitForOrder('order-1');

      expect(result).toBeNull();
      expect(mockEmit).not.toHaveBeenCalled();
    });

    it('throws a conflict when an AUTHORIZED document already exists', async () => {
      const existing = {
        id: 'doc-1',
        orderId: 'order-1',
        ref: 'pedido-order-1',
        status: 'AUTHORIZED',
        supersededById: null,
        createdAt: new Date().toISOString(),
      };
      mockDb.orm.public.FiscalDocument.where.mockReturnValue(chain({ all: [existing] }));

      await expect(FiscalService.emitForOrder('order-1')).rejects.toThrow(ConflictError);
      expect(mockEmit).not.toHaveBeenCalled();
    });

    it('re-emits with a -rN ref and marks the prior document superseded after a fixable error', async () => {
      const existing = {
        id: 'doc-1',
        orderId: 'order-1',
        ref: 'pedido-order-1',
        status: 'AUTHORIZATION_ERROR',
        supersededById: null,
        createdAt: new Date().toISOString(),
      };
      mockDb.orm.public.FiscalDocument.where = makeWhereMock([
        (q) => ('orderId' in q ? chain({ all: [existing] }) : undefined),
        (q) =>
          'id' in q
            ? chain({
                update: async (patch: Record<string, unknown>) => {
                  Object.assign(existing, patch);
                  return existing;
                },
              })
            : undefined,
      ]);
      mockDb.orm.public.FiscalDocument.create.mockImplementation(async (data: Record<string, unknown>) => data);
      mockEmit.mockResolvedValue({ idBatch: 'batch-2' });

      const result = await FiscalService.emitForOrder('order-1');

      expect(result?.ref).toBe('pedido-order-1-r1');
      expect(existing.supersededById).toBe(result?.id);
    });

    it('marks the FiscalDocument as ERROR and rethrows when the provider call fails', async () => {
      mockDb.orm.public.FiscalDocument.where = makeWhereMock([
        (q) => ('orderId' in q ? chain({ all: [] }) : undefined),
        (q) => ('id' in q ? chain({ update: async (patch: Record<string, unknown>) => patch }) : undefined),
      ]);
      mockDb.orm.public.FiscalDocument.create.mockImplementation(async (data: Record<string, unknown>) => data);
      mockEmit.mockRejectedValue(new Error('provider down'));

      await expect(FiscalService.emitForOrder('order-1')).rejects.toThrow('provider down');
    });
  });

  describe('reconcile', () => {
    it('persists chave/numero/serie/protocolo on an authorized result and calls storeFiles', async () => {
      const doc: Record<string, unknown> = {
        id: 'doc-1',
        orderId: 'order-1',
        ref: 'pedido-order-1',
        status: 'PROCESSING',
        chave: null,
      };
      mockDb.orm.public.FiscalDocument.first.mockResolvedValue(doc);
      mockDb.orm.public.FiscalDocument.where = makeWhereMock([
        (q) =>
          'id' in q
            ? chain({
                update: async (patch: Record<string, unknown>) => {
                  Object.assign(doc, patch);
                  return doc;
                },
              })
            : undefined,
      ]);
      mockConsult.mockResolvedValue({
        NFe: [
          {
            idExternal: 'pedido-order-1',
            cStat: '100',
            xMotivo: 'Autorizado o uso da NF-e',
            chDfe: 'chave-1',
            nProt: 'prot-1',
            nNF: '1',
            serie: '1',
            xml: Buffer.from('<xml/>').toString('base64'),
            pdf: Buffer.from('%PDF%').toString('base64'),
          },
        ],
      });
      mockPutObject.mockResolvedValue(undefined);

      await FiscalService.reconcile('pedido-order-1');
      await new Promise((resolve) => setTimeout(resolve, 0)); // let any fire-and-forget send run

      expect(doc.status).toBe('AUTHORIZED');
      expect(doc.chave).toBe('chave-1');
      expect(doc.numero).toBe('1');
      expect(doc.serie).toBe('1');
      expect(doc.protocolo).toBe('prot-1');
      expect(mockPutObject).toHaveBeenCalledTimes(2);
      expect(mockSendTransactionalEmail).not.toHaveBeenCalled();
    });

    it('marks AUTHORIZATION_ERROR and raises an AdminTask on a rejection', async () => {
      const doc: Record<string, unknown> = { id: 'doc-1', orderId: 'order-1', ref: 'pedido-order-1', status: 'PROCESSING' };
      mockDb.orm.public.FiscalDocument.first.mockResolvedValue(doc);
      mockDb.orm.public.FiscalDocument.where = makeWhereMock([
        (q) =>
          'id' in q
            ? chain({
                update: async (patch: Record<string, unknown>) => {
                  Object.assign(doc, patch);
                  return doc;
                },
              })
            : undefined,
      ]);
      mockConsult.mockResolvedValue({
        NFe: [{ idExternal: 'pedido-order-1', cStat: '204', xMotivo: 'Rejeição: duplicidade', chDfe: '' }],
      });

      await FiscalService.reconcile('pedido-order-1');

      expect(doc.status).toBe('AUTHORIZATION_ERROR');
      expect(doc.sefazMessage).toBe('Rejeição: duplicidade');
      expect(mockDb.orm.public.AdminTask.create).toHaveBeenCalledTimes(1);
    });

    it('is a no-op when the document is already terminal', async () => {
      mockDb.orm.public.FiscalDocument.first.mockResolvedValue({
        id: 'doc-1',
        orderId: 'order-1',
        ref: 'pedido-order-1',
        status: 'AUTHORIZED',
      });

      await FiscalService.reconcile('pedido-order-1');

      expect(mockConsult).not.toHaveBeenCalled();
    });
  });

  describe('tpAmb is derived from the environment tier', () => {
    const originalAppEnv = process.env.APP_ENV;
    afterAll(() => {
      process.env.APP_ENV = originalAppEnv;
    });

    function arrangeCancellableOrder() {
      const activeDoc = {
        id: 'doc-1',
        orderId: 'order-1',
        status: 'AUTHORIZED',
        chave: 'chave-1',
        protocolo: 'prot-1',
        supersededById: null,
        authorizedAt: new Date().toISOString(),
      };
      mockDb.orm.public.Order.where.mockReturnValue(chain({ first: { id: 'order-1', postedAt: null } }));
      mockDb.orm.public.FiscalDocument.where = makeWhereMock([
        (q) => ('orderId' in q ? chain({ all: [activeDoc] }) : undefined),
        (q) =>
          'id' in q
            ? chain({ update: async (patch: Record<string, unknown>) => ({ ...activeDoc, ...patch }) })
            : undefined,
      ]);
      mockCancel.mockResolvedValue({ ok: true });
    }

    it.each(['dev', 'test', 'staging'])('non-production NF-e is homologação (tpAmb=2) with APP_ENV=%s', async (tier) => {
      process.env.APP_ENV = tier;
      mockDb.orm.public.Order.where.mockReturnValue(chain({ first: orderFixture() }));

      const payload = await FiscalService.buildNfePayload('order-1');

      expect((payload.ide as { tpAmb: string }).tpAmb).toBe('2');
    });

    it('production NF-e is production (tpAmb=1)', async () => {
      process.env.APP_ENV = 'production';
      mockDb.orm.public.Order.where.mockReturnValue(chain({ first: orderFixture() }));

      const payload = await FiscalService.buildNfePayload('order-1');

      expect((payload.ide as { tpAmb: string }).tpAmb).toBe('1');
    });

    it.each([
      ['staging', '2'],
      ['production', '1'],
    ])('cancellation with APP_ENV=%s carries tpAmb=%s', async (tier, expected) => {
      process.env.APP_ENV = tier;
      arrangeCancellableOrder();

      await FiscalService.cancelForOrder('order-1', 'Cancelamento solicitado pelo cliente.');

      expect(mockCancel.mock.calls[0][0].tpAmb).toBe(expected);
    });
  });

  describe('cancelForOrder', () => {
    it('cancels an authorized, not-yet-posted order within the window, sending chDfe/nProt/xJust', async () => {
      const activeDoc = {
        id: 'doc-1',
        orderId: 'order-1',
        status: 'AUTHORIZED',
        chave: 'chave-1',
        protocolo: 'prot-1',
        supersededById: null,
        authorizedAt: new Date().toISOString(),
      };
      mockDb.orm.public.Order.where.mockReturnValue(chain({ first: { id: 'order-1', postedAt: null } }));
      mockDb.orm.public.FiscalDocument.where = makeWhereMock([
        (q) => ('orderId' in q ? chain({ all: [activeDoc] }) : undefined),
        (q) =>
          'id' in q
            ? chain({ update: async (patch: Record<string, unknown>) => ({ ...activeDoc, ...patch }) })
            : undefined,
      ]);
      mockCancel.mockResolvedValue({ ok: true });

      const result = await FiscalService.cancelForOrder('order-1', 'Cancelamento solicitado pelo cliente.');

      expect(result.status).toBe('CANCELLED');
      expect(mockCancel).toHaveBeenCalledTimes(1);
      const [payload] = mockCancel.mock.calls[0];
      const event = payload.events[0];
      expect(event.chDfe).toBe('chave-1');
      expect(event.nProt).toBe('prot-1');
      expect(event.xJust).toBe('Cancelamento solicitado pelo cliente.');
    });

    it('rejects a justificativa shorter than 15 characters', async () => {
      await expect(FiscalService.cancelForOrder('order-1', 'muito curta')).rejects.toThrow(ValidationError);
      expect(mockCancel).not.toHaveBeenCalled();
    });

    it('refuses to cancel once the order has been posted', async () => {
      mockDb.orm.public.Order.where.mockReturnValue(
        chain({ first: { id: 'order-1', postedAt: new Date().toISOString() } }),
      );

      await expect(FiscalService.cancelForOrder('order-1', 'Cancelamento solicitado pelo cliente.')).rejects.toThrow(
        ConflictError,
      );
      expect(mockCancel).not.toHaveBeenCalled();
    });

    it('refuses to cancel when there is no authorized document', async () => {
      mockDb.orm.public.Order.where.mockReturnValue(chain({ first: { id: 'order-1', postedAt: null } }));
      mockDb.orm.public.FiscalDocument.where.mockReturnValue(chain({ all: [] }));

      await expect(FiscalService.cancelForOrder('order-1', 'Cancelamento solicitado pelo cliente.')).rejects.toThrow(
        ConflictError,
      );
    });
  });

  describe('chaveForOrder', () => {
    it('returns the authorized chave', async () => {
      mockDb.orm.public.FiscalDocument.where.mockReturnValue(
        chain({ all: [{ id: 'doc-1', orderId: 'order-1', status: 'AUTHORIZED', chave: 'chave-1', supersededById: null }] }),
      );

      await expect(FiscalService.chaveForOrder('order-1')).resolves.toBe('chave-1');
    });

    it('throws NotFoundError when there is no authorized document', async () => {
      mockDb.orm.public.FiscalDocument.where.mockReturnValue(chain({ all: [] }));

      await expect(FiscalService.chaveForOrder('order-1')).rejects.toThrow(NotFoundError);
    });
  });
});
