import crypto from 'node:crypto';
import { ValidationError, ConflictError, NotFoundError, InfrastructureError, ExternalServiceError } from '@/lib/errors';
import { decryptFiscalDoc, encryptFiscalDoc, FISCAL_KEY_VERSION_METADATA } from './fiscalCrypto';

const mockRuntimeQuery = jest.fn();
const mockDb = {
  orm: {
    public: {
      Order: { where: jest.fn() },
      Shipment: { where: jest.fn() },
      FiscalDocument: { first: jest.fn(), where: jest.fn(), create: jest.fn() },
      AdminTask: { create: jest.fn(), where: jest.fn() },
    },
  },
  raw: {
    sql: jest.fn(() => ({
      returnsRow: () => ({ build: () => 'sql-plan' }),
      affectedCount: () => ({ build: () => 'lock-plan' }),
    })),
  },
  runtime: jest.fn(() => ({ query: mockRuntimeQuery })),
  // `AdminTaskService.raise` runs inside a transaction, on the same mocks.
  transaction: jest.fn(),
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
const mockDanfe = jest.fn();
const mockXmlFile = jest.fn();
const mockCancel = jest.fn();
jest.mock('@/services/fiscal/dados-jah.service', () => ({
  DadosJahService: {
    emit: (...args: unknown[]) => mockEmit(...args),
    consult: (...args: unknown[]) => mockConsult(...args),
    danfe: (...args: unknown[]) => mockDanfe(...args),
    xml: (...args: unknown[]) => mockXmlFile(...args),
    cancel: (...args: unknown[]) => mockCancel(...args),
  },
  SEFAZ_AUTHORIZED_CSTAT: '100',
}));

const mockPutObject = jest.fn();
const mockGetObjectWithMetadata = jest.fn();
jest.mock('@/services/storage/s3.service', () => ({
  S3Service: {
    putObject: (...args: unknown[]) => mockPutObject(...args),
    getObjectWithMetadata: (...args: unknown[]) => mockGetObjectWithMetadata(...args),
  },
}));

const mockSendNfeAuthorizedEmail = jest.fn();
jest.mock('@/services/notifications/order-notification.service', () => ({
  sendNfeAuthorizedEmail: (...args: unknown[]) => mockSendNfeAuthorizedEmail(...args),
}));

const mockCepLookup = jest.fn();
jest.mock('@/services/address/cep.service', () => ({
  CepService: { lookup: (...args: unknown[]) => mockCepLookup(...args) },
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
function chain(opts: {
  first?: unknown;
  all?: unknown[];
  update?: (patch: Record<string, unknown>) => unknown;
  /** `false` simulates a lost claim: the conditional `updateAll` matches no row. */
  claim?: boolean;
}) {
  const obj: Record<string, unknown> = {};
  obj.include = () => obj;
  obj.first = async () => opts.first;
  obj.all = async () => opts.all ?? [];
  obj.update = async (patch: Record<string, unknown>) =>
    typeof opts.update === 'function' ? opts.update(patch) : { ...(opts.first as object), ...patch };
  obj.updateAll = async (patch: Record<string, unknown>) => (opts.claim === false ? [] : [await (obj.update as (p: Record<string, unknown>) => Promise<unknown>)(patch)]);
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
    status: 'PAYMENT_APPROVED',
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
      ibge: '3304557',
      complement: null,
    },
    shippingQuote: { price: '15.00' },
    ...overrides,
  };
}

const TEST_KEY_V1 = crypto.randomBytes(32).toString('base64');
const TEST_KEY_V2 = crypto.randomBytes(32).toString('base64');

describe('FiscalService', () => {
  const originalKeys = process.env.FISCAL_DOCS_ENCRYPTION_KEYS;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.FISCAL_DOCS_ENCRYPTION_KEYS = `v1:${TEST_KEY_V1}`;
    mockGetStoreConfig.mockResolvedValue(baseConfig);
    mockAssertConfigured.mockResolvedValue(undefined);
    mockSendNfeAuthorizedEmail.mockResolvedValue(undefined);
    mockDb.orm.public.Order.where.mockReturnValue(chain({ first: orderFixture({ status: 'PAYMENT_APPROVED' }) }));
    mockDb.orm.public.AdminTask.where.mockReturnValue(chain({ first: null }));
    mockDb.orm.public.AdminTask.create.mockImplementation(async (data: Record<string, unknown>) => data);
    mockDb.raw.sql.mockImplementation(() => ({
      returnsRow: () => ({ build: () => 'sql-plan' }),
      affectedCount: () => ({ build: () => 'lock-plan' }),
    }));
    mockDb.transaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
      fn({ orm: mockDb.orm, execute: jest.fn() }),
    );
    mockDb.runtime.mockImplementation(() => ({ query: mockRuntimeQuery }));
    mockRuntimeQuery.mockImplementation(async function* () {
      yield { lastNumero: 1 };
    });
  });

  afterAll(() => {
    if (originalKeys === undefined) delete process.env.FISCAL_DOCS_ENCRYPTION_KEYS;
    else process.env.FISCAL_DOCS_ENCRYPTION_KEYS = originalKeys;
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

    it('normalizes CFOP leading digit to 5 for a same-state sale even if stored CFOP starts with 6', async () => {
      const order = orderFixture({
        orderItems: [{ id: 'item-1', productId: 'prod-1', quantity: 1, price: '50.00', product: product({ cfop: '6102' }) }],
        shippingAddress: { ...orderFixture().shippingAddress, state: 'SP' },
      });
      mockDb.orm.public.Order.where.mockReturnValue(chain({ first: order }));

      const payload = await FiscalService.buildNfePayload('order-1');

      const det = payload.det as DetLine[];
      expect(det[0].prod.CFOP).toBe('5102');
      expect((payload.ide as Record<string, unknown>).idDest).toBe(1);
    });

    it('sets vFrete from locked ShippingQuote, sets vSeg to 0.00, and satisfies SEFAZ W16-10', async () => {
      mockDb.orm.public.Order.where.mockReturnValue(chain({ first: orderFixture({ total: '105.00' }) }));

      const payload = await FiscalService.buildNfePayload('order-1');

      const total = payload.total as TotalShape;
      expect(total.ICMSTot.vProd).toBe('100.00');
      expect(total.ICMSTot.vDesc).toBe('10.00');
      expect(total.ICMSTot.vFrete).toBe('15.00');
      expect(total.ICMSTot.vSeg).toBe('0.00');
      expect(total.ICMSTot.vNF).toBe('105.00');
      const net =
        Number(total.ICMSTot.vProd) -
        Number(total.ICMSTot.vDesc) +
        Number(total.ICMSTot.vFrete) +
        Number(total.ICMSTot.vSeg);
      expect(net.toFixed(2)).toBe(total.ICMSTot.vNF);
    });

    it.each([null, undefined, '', '   '])('raises ValidationError when recipientCpf is missing or blank (%p)', async (badCpf) => {
      const order = orderFixture({
        shippingAddress: { ...orderFixture().shippingAddress, recipientCpf: badCpf },
      });
      mockDb.orm.public.Order.where.mockReturnValue(chain({ first: order }));

      await expect(FiscalService.buildNfePayload('order-1')).rejects.toThrow(ValidationError);
    });

    it('prorates freight and discount across multi-item lines so item sums equal ICMSTot to the cent and sets indTot', async () => {
      const order = orderFixture({
        subtotal: '90.00',
        discount: '1.00',
        total: '99.00',
        shippingQuote: { price: '10.00' },
        orderItems: [
          { id: 'item-1', productId: 'prod-1', quantity: 1, price: '30.00', product: product({ id: 'prod-1' }) },
          { id: 'item-2', productId: 'prod-2', quantity: 1, price: '30.00', product: product({ id: 'prod-2' }) },
          { id: 'item-3', productId: 'prod-3', quantity: 1, price: '30.00', product: product({ id: 'prod-3' }) },
        ],
      });
      mockDb.orm.public.Order.where.mockReturnValue(chain({ first: order }));

      const payload = await FiscalService.buildNfePayload('order-1');

      const det = payload.det as DetLine[];
      const total = payload.total as TotalShape;
      expect(det).toHaveLength(3);
      for (const item of det) {
        expect(item.prod.indTot).toBe(1);
      }
      expect(det.map((d) => d.prod.vFrete)).toEqual(['3.33', '3.33', '3.34']);
      expect(det.map((d) => d.prod.vDesc)).toEqual(['0.33', '0.33', '0.34']);
      const sumFreteCents = det.reduce((acc, d) => acc + Math.round(Number(d.prod.vFrete) * 100), 0);
      const sumDescCents = det.reduce((acc, d) => acc + Math.round(Number(d.prod.vDesc) * 100), 0);
      expect(sumFreteCents).toBe(1000);
      expect(sumDescCents).toBe(100);
      expect(total.ICMSTot.vFrete).toBe('10.00');
      expect(total.ICMSTot.vDesc).toBe('1.00');
    });

    it('includes mandatory ide fields, dest.indIEDest, flat PIS/COFINS blocks, and ICMSTot vPIS/vCOFINS', async () => {
      mockDb.orm.public.Order.where.mockReturnValue(chain({ first: orderFixture({ total: '105.00' }) }));

      const payload = await FiscalService.buildNfePayload('order-1');

      const ide = payload.ide as Record<string, unknown>;
      const dest = payload.dest as Record<string, unknown>;
      const det = payload.det as DetLine[];
      const total = payload.total as TotalShape;

      expect(ide).toMatchObject({
        mod: 55,
        serie: '1',
        nNF: '1',
        tpNF: 1,
        idDest: 2,
        cMunFG: '3550308',
        finNFe: 1,
        indFinal: 1,
        indPres: 2,
        indIntermed: 0,
      });
      expect(typeof ide.serie).toBe('string');
      expect(String(ide.dhEmi)).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}-03:00$/);
      expect(dest.indIEDest).toBe(9);
      expect((dest.enderDest as Record<string, unknown>).cMun).toBe('3304557');
      expect(mockCepLookup).not.toHaveBeenCalled();
      expect(det[0].imposto.PIS).toEqual({ CST: '99', vBC: '0.00', pPIS: '0.00', vPIS: '0.00' });
      expect(det[0].imposto.COFINS).toEqual({ CST: '99', vBC: '0.00', pCOFINS: '0.00', vCOFINS: '0.00' });
      expect(total.ICMSTot.vPIS).toBe('0.00');
      expect(total.ICMSTot.vCOFINS).toBe('0.00');
    });

    it('falls back to CepService.lookup when OrderShippingAddress.ibge is null', async () => {
      const order = orderFixture({
        total: '105.00',
        shippingAddress: { ...orderFixture().shippingAddress, ibge: null, cep: '01310100', city: 'São Paulo', state: 'SP' },
      });
      mockDb.orm.public.Order.where.mockReturnValue(chain({ first: order }));
      mockCepLookup.mockResolvedValueOnce({
        ok: true,
        value: { cep: '01310100', street: 'Av. Paulista', neighborhood: 'Bela Vista', city: 'São Paulo', state: 'SP', ibge: '3550308' },
      });

      const payload = await FiscalService.buildNfePayload('order-1');

      const dest = payload.dest as Record<string, unknown>;
      expect(mockCepLookup).toHaveBeenCalledWith('01310100');
      expect((dest.enderDest as Record<string, unknown>).cMun).toBe('3550308');
    });

    it('throws ValidationError when OrderShippingAddress.ibge is missing and CepService cannot resolve one', async () => {
      const order = orderFixture({
        shippingAddress: { ...orderFixture().shippingAddress, ibge: null, cep: '20040020' },
      });
      mockDb.orm.public.Order.where.mockReturnValue(chain({ first: order }));
      mockCepLookup.mockResolvedValueOnce({ ok: false, error: { kind: 'UNAVAILABLE' } });

      await expect(FiscalService.buildNfePayload('order-1')).rejects.toThrow(ValidationError);
    });

    it('rejects malformed non-7-digit OrderShippingAddress.ibge when CepService cannot resolve a valid 7-digit code', async () => {
      const order = orderFixture({
        shippingAddress: { ...orderFixture().shippingAddress, ibge: '123', cep: '20040020' },
      });
      mockDb.orm.public.Order.where.mockReturnValue(chain({ first: order }));
      mockCepLookup.mockResolvedValueOnce({ ok: false, error: { kind: 'UNAVAILABLE' } });

      await expect(FiscalService.buildNfePayload('order-1')).rejects.toThrow(ValidationError);
      expect(mockCepLookup).toHaveBeenCalledWith('20040020');
    });

    it('raises a typed fiscal-classification error when a product has no ncm', async () => {
      const order = orderFixture({
        orderItems: [{ id: 'item-1', productId: 'prod-1', quantity: 1, price: '50.00', product: product({ ncm: null }) }],
      });
      mockDb.orm.public.Order.where.mockReturnValue(chain({ first: order }));

      await expect(FiscalService.buildNfePayload('order-1')).rejects.toThrow(ValidationError);
    });

    it.each([1, 2, 4])('emits CSOSN 102 ICMS block for Simples/MEI regime %i', async (regimeTributario) => {
      mockGetStoreConfig.mockResolvedValue({ ...baseConfig, regimeTributario });
      mockDb.orm.public.Order.where.mockReturnValue(chain({ first: orderFixture() }));

      const payload = await FiscalService.buildNfePayload('order-1');

      const emit = payload.emit as Record<string, unknown>;
      const det = payload.det as DetLine[];
      expect(emit.CRT).toBe(regimeTributario);
      expect(det[0].imposto.ICMS).toEqual({ orig: 0, CSOSN: '102' });
    });

    it('emits Regime Normal CST 00 ICMS block for regime 3', async () => {
      mockGetStoreConfig.mockResolvedValue({ ...baseConfig, regimeTributario: 3 });
      mockDb.orm.public.Order.where.mockReturnValue(chain({ first: orderFixture() }));

      const payload = await FiscalService.buildNfePayload('order-1');

      const emit = payload.emit as Record<string, unknown>;
      const det = payload.det as DetLine[];
      expect(emit.CRT).toBe(3);
      expect(det[0].imposto.ICMS).toEqual({
        orig: 0,
        CST: '00',
        modBC: 0,
        vBC: '0.00',
        pICMS: '0.00',
        vICMS: '0.00',
      });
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
      expect(payload.NFe[0].infNF.ide.serie).toBe('1');
      expect(payload.NFe[0].infNF.ide.nNF).toBe('1');
      expect(String(payload.NFe[0].infNF.ide.dhEmi)).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}-03:00$/);
    });

    it('surfaces array validation messages from Dados Jah 400 responses on emit failure', async () => {
      const updates: Array<Record<string, unknown>> = [];
      mockDb.orm.public.FiscalDocument.where = makeWhereMock([
        (q) => ('orderId' in q ? chain({ all: [] }) : undefined),
        (q) =>
          'id' in q
            ? chain({
                update: async (patch: Record<string, unknown>) => {
                  updates.push(patch);
                  return patch;
                },
              })
            : undefined,
      ]);
      mockDb.orm.public.FiscalDocument.create.mockImplementation(async (data: Record<string, unknown>) => data);
      mockEmit.mockRejectedValue(
        new ExternalServiceError('DadosJah.emit HTTP 400', {
          provider: {
            provider: 'DadosJah',
            operation: 'emit',
            status: 400,
            body: JSON.stringify({
              statusCode: 400,
              message: ['O campo serie deve ser uma string.', 'O campo tpNF deve conter apenas números.'],
              error: 'Bad Request',
            }),
          },
        }),
      );

      await expect(FiscalService.emitForOrder('order-1')).rejects.toThrow(ExternalServiceError);
      expect(updates.at(-1)?.sefazMessage).toContain('O campo serie deve ser uma string.');
      expect(updates.at(-1)?.sefazMessage).toContain('O campo tpNF deve conter apenas números.');
    });

    // fix-nfe-emit-html-404-ambiguous: on 2026-11-30 the emit POST got an HTML 404 page after 15 s, yet SEFAZ
    // authorized the NF-e. A 4xx that is not the provider's own JSON answer carries no verdict.
    it.each([
      ['an HTML 404 page', 404, '<!DOCTYPE html><html><body>Not Found</body></html>'],
      ['an empty 404', 404, ''],
      ['a JSON 404 (route answer, not a refusal)', 404, JSON.stringify({ statusCode: 404, message: 'Cannot POST /v1/nfe' })],
    ])('leaves the document PROCESSING for the reconcile on %s', async (_label, status, body) => {
      const updates: Array<Record<string, unknown>> = [];
      mockDb.orm.public.FiscalDocument.where = makeWhereMock([
        (q) => ('orderId' in q ? chain({ all: [] }) : undefined),
        (q) =>
          'id' in q
            ? chain({
                update: async (patch: Record<string, unknown>) => {
                  updates.push(patch);
                  return patch;
                },
              })
            : undefined,
      ]);
      mockDb.orm.public.FiscalDocument.create.mockImplementation(async (data: Record<string, unknown>) => data);
      mockEmit.mockRejectedValue(
        new ExternalServiceError(`DadosJah.emit HTTP ${status}`, { provider: { provider: 'DadosJah', operation: 'emit', status, body } }),
      );

      // A distinct code, so the admin is told the NF-e is being confirmed, not to try again.
      await expect(FiscalService.emitForOrder('order-1')).rejects.toMatchObject({ code: 'NFE_EMISSION_PENDING' });
      expect(updates.some((u) => u.status === 'ERROR')).toBe(false);
      expect(updates.some((u) => 'lastResponseJson' in u)).toBe(true);
    });

    it('a JSON refusal longer than the stored body limit still fails the document (not pending)', async () => {
      const updates: Array<Record<string, unknown>> = [];
      mockDb.orm.public.FiscalDocument.where = makeWhereMock([
        (q) => ('orderId' in q ? chain({ all: [] }) : undefined),
        (q) =>
          'id' in q
            ? chain({
                update: async (patch: Record<string, unknown>) => {
                  updates.push(patch);
                  return patch;
                },
              })
            : undefined,
      ]);
      mockDb.orm.public.FiscalDocument.create.mockImplementation(async (data: Record<string, unknown>) => data);
      const message = Array.from({ length: 80 }, (_, i) => `O campo item${i} contém um valor inválido para a SEFAZ.`);
      mockEmit.mockRejectedValue(
        new ExternalServiceError('DadosJah.emit HTTP 400', {
          provider: { provider: 'DadosJah', operation: 'emit', status: 400, body: JSON.stringify({ statusCode: 400, message }) },
        }),
      );

      await expect(FiscalService.emitForOrder('order-1')).rejects.not.toMatchObject({ code: 'NFE_EMISSION_PENDING' });
      expect(updates.some((u) => u.status === 'ERROR')).toBe(true);
    });

    it('does not allocate an NF-e number when payload validation fails before emission', async () => {
      mockDb.orm.public.Order.where.mockReturnValue(
        chain({ first: orderFixture({ shippingAddress: { ...orderFixture().shippingAddress, recipientCpf: '' } }) }),
      );
      mockDb.orm.public.FiscalDocument.where.mockReturnValue(chain({ all: [] }));

      await expect(FiscalService.emitForOrder('order-1')).rejects.toThrow(ValidationError);
      expect(mockRuntimeQuery).not.toHaveBeenCalled();
    });

    it('settles AUTHORIZED and encrypts plain XML + base64 DANFE when sync emit returns NFe[]', async () => {
      let currentDoc: Record<string, unknown> = {
        id: 'doc-sync-1',
        orderId: 'order-1',
        ref: 'pedido-order-1',
        status: 'PROCESSING',
      };
      mockDb.orm.public.FiscalDocument.where = makeWhereMock([
        (q) => ('orderId' in q ? chain({ all: [] }) : undefined),
        (q) =>
          'id' in q
            ? chain({
                first: currentDoc,
                update: async (patch: Record<string, unknown>) => {
                  currentDoc = { ...currentDoc, ...patch };
                  return currentDoc;
                },
              })
            : undefined,
      ]);
      mockDb.orm.public.FiscalDocument.create.mockImplementation(async (data: Record<string, unknown>) => {
        currentDoc = { ...data };
        return currentDoc;
      });
      mockPutObject.mockResolvedValue(undefined);
      mockEmit.mockResolvedValue({
        NFe: [
          {
            idExternal: 'pedido-order-1',
            cStat: '100',
            xMotivo: 'Autorizado o uso da NF-e',
            chDfe: '35261169137874000191550010000000041000000001',
            nNF: '4',
            serie: '1',
            nProt: '135260010208736',
            xml: '<?xml version="1.0" encoding="UTF-8"?><nfeProc />',
            pdf: Buffer.from('%PDF-1.4\nmock').toString('base64'),
          },
        ],
      });

      const result = await FiscalService.emitForOrder('order-1');

      expect(mockEmit.mock.calls[0]?.[0]?.async).toBe(false);
      expect(result?.status).toBe('AUTHORIZED');
      expect(result?.xmlS3Key).toBe('nfe/35261169137874000191550010000000041000000001.xml');
      expect(result?.danfeS3Key).toBe('nfe/35261169137874000191550010000000041000000001.pdf');
      expect(mockPutObject).toHaveBeenCalledTimes(2);
      const xmlCipher = mockPutObject.mock.calls[0][1] as Buffer;
      const xmlMeta = mockPutObject.mock.calls[0][3].metadata as Record<string, string>;
      expect(decryptFiscalDoc(xmlCipher, xmlMeta[FISCAL_KEY_VERSION_METADATA], `v1:${TEST_KEY_V1}`).toString('utf8')).toBe(
        '<?xml version="1.0" encoding="UTF-8"?><nfeProc />',
      );
      expect(mockConsult).not.toHaveBeenCalled();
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
      // The old ref is asked first (fix-nfe-authorized-error-flip): the provider confirms the rejection.
      mockConsult.mockResolvedValue({ NFe: [{ idExternal: 'pedido-order-1', cStat: '539', xMotivo: 'Rejeição: duplicidade' }] });

      const result = await FiscalService.emitForOrder('order-1');

      expect(mockConsult).toHaveBeenCalledWith({ idExternal: 'pedido-order-1' });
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

    it('emits again from an ERROR document (Reemitir) with a -rN ref', async () => {
      const failed = {
        id: 'doc-1',
        orderId: 'order-1',
        ref: 'pedido-order-1',
        status: 'ERROR',
        supersededById: null,
        createdAt: new Date().toISOString(),
      };
      mockDb.orm.public.FiscalDocument.where = makeWhereMock([
        (q) => ('orderId' in q ? chain({ all: [failed] }) : undefined),
        (q) => ('id' in q ? chain({ update: async (patch: Record<string, unknown>) => Object.assign(failed, patch) }) : undefined),
      ]);
      mockDb.orm.public.FiscalDocument.create.mockImplementation(async (data: Record<string, unknown>) => data);
      mockEmit.mockResolvedValue({ idBatch: 'batch-3' });
      // The re-emission first asks about the old ref: the provider never issued it.
      mockConsult.mockRejectedValue(
        new ExternalServiceError('DadosJah.consult HTTP 400', {
          provider: { provider: 'DadosJah', operation: 'consult', status: 400, body: 'Nenhuma NFe encontrada' },
        }),
      );

      const result = await FiscalService.emitForOrder('order-1');

      expect(mockConsult).toHaveBeenCalledWith({ idExternal: 'pedido-order-1' });
      expect(result?.ref).toBe('pedido-order-1-r1');
      expect(mockEmit).toHaveBeenCalledTimes(1);
    });

    it.each(['AWAITING_PAYMENT', 'CANCELLED'])(
      'refuses to emit for an unpaid order (%s) and sends nothing to the provider',
      async (status) => {
        mockDb.orm.public.Order.where.mockReturnValue(chain({ first: orderFixture({ status }) }));
        mockDb.orm.public.FiscalDocument.where.mockReturnValue(chain({ all: [] }));

        await expect(FiscalService.emitForOrder('order-1')).rejects.toThrow(ConflictError);

        expect(mockDb.orm.public.FiscalDocument.create).not.toHaveBeenCalled();
        expect(mockEmit).not.toHaveBeenCalled();
      },
    );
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
      expect(mockSendNfeAuthorizedEmail).toHaveBeenCalledTimes(1);
      expect(mockSendNfeAuthorizedEmail).toHaveBeenCalledWith('order-1');
    });

    // fix-nfe-danfe-before-buyer-email: on 2026-11-30 the consult answer had the XML but an empty `pdf`. The DANFE
    // was never stored, yet the buyer got "nota fiscal disponível" with a link that could only 404.
    describe('the buyer e-mail waits for both stored files', () => {
      const authorizedNfe = (extra: Record<string, unknown>) => ({
        idExternal: 'pedido-order-1',
        cStat: '100',
        xMotivo: 'Autorizado o uso da NF-e',
        chDfe: 'chave-1',
        nProt: 'prot-1',
        nNF: '1',
        serie: '1',
        xml: Buffer.from('<xml/>').toString('base64'),
        ...extra,
      });
      let doc: Record<string, unknown>;
      beforeEach(() => {
        doc = { id: 'doc-1', orderId: 'order-1', ref: 'pedido-order-1', status: 'PROCESSING', chave: null };
        mockDb.orm.public.FiscalDocument.first.mockResolvedValue(doc);
        mockDb.orm.public.FiscalDocument.where = makeWhereMock([
          (q) => ('id' in q ? chain({ first: doc, update: async (patch: Record<string, unknown>) => Object.assign(doc, patch) }) : undefined),
        ]);
        mockPutObject.mockResolvedValue(undefined);
      });

      it('fetches a DANFE missing from the answer, stores it, then e-mails the buyer once', async () => {
        mockConsult.mockResolvedValue({ NFe: [authorizedNfe({ pdf: '' })] });
        mockDanfe.mockResolvedValue({ NFe: [authorizedNfe({ pdf: Buffer.from('%PDF%').toString('base64') })] });

        await FiscalService.reconcile('pedido-order-1');

        expect(mockDanfe).toHaveBeenCalledWith({ idExternal: 'pedido-order-1' });
        expect(doc.danfeS3Key).toBe('nfe/chave-1.pdf');
        expect(doc.xmlS3Key).toBe('nfe/chave-1.xml');
        expect(mockSendNfeAuthorizedEmail).toHaveBeenCalledTimes(1);
      });

      it('sends no e-mail and raises an AdminTask when the DANFE cannot be fetched; the NF-e stays AUTHORIZED', async () => {
        mockConsult.mockResolvedValue({ NFe: [authorizedNfe({ pdf: '' })] });
        mockDanfe.mockRejectedValue(new ExternalServiceError('DadosJah.danfe HTTP 500'));

        await FiscalService.reconcile('pedido-order-1');

        expect(doc.status).toBe('AUTHORIZED');
        expect(doc.danfeS3Key).toBeUndefined();
        expect(mockSendNfeAuthorizedEmail).not.toHaveBeenCalled();
        expect(mockDb.orm.public.AdminTask.create).toHaveBeenCalled();
      });

      it('a failed XML recovery does not stop the DANFE recovery', async () => {
        doc.status = 'AUTHORIZED';
        doc.chave = 'chave-1';
        mockConsult.mockResolvedValue({ NFe: [authorizedNfe({ xml: '', pdf: '' })] });
        mockXmlFile.mockRejectedValue(new ExternalServiceError('DadosJah.xml HTTP 404'));
        mockDanfe.mockResolvedValue({ NFe: [authorizedNfe({ pdf: Buffer.from('%PDF%').toString('base64') })] });

        await expect(FiscalService.storeFiles('pedido-order-1')).resolves.toBe(false);
        expect(doc.danfeS3Key).toBe('nfe/chave-1.pdf');
      });

      it('closes the open "files not stored" task once a later retry stores both files', async () => {
        doc.status = 'AUTHORIZED';
        doc.chave = 'chave-1';
        doc.xmlS3Key = 'nfe/chave-1.xml';
        const closed: Array<Record<string, unknown>> = [];
        const taskWhere = jest.fn(() => ({ updateAll: async (patch: Record<string, unknown>) => { closed.push(patch); return []; } }));
        mockDb.orm.public.AdminTask.where = taskWhere;
        mockConsult.mockResolvedValue({ NFe: [authorizedNfe({ pdf: Buffer.from('%PDF%').toString('base64') })] });

        await expect(FiscalService.storeFiles('pedido-order-1', undefined, undefined, { raiseTask: false })).resolves.toBe(true);
        expect(taskWhere).toHaveBeenCalledWith(expect.objectContaining({ fiscalDocumentId: doc.id, status: 'OPEN' }));
        expect(closed[0]).toMatchObject({ status: 'RESOLVED' });
      });

      it('storeFiles reports whether both files are stored', async () => {
        doc.status = 'AUTHORIZED';
        doc.chave = 'chave-1';
        mockConsult.mockResolvedValue({ NFe: [authorizedNfe({ pdf: '' })] });
        mockDanfe.mockResolvedValue({ NFe: [authorizedNfe({ pdf: '' })] });
        await expect(FiscalService.storeFiles('pedido-order-1')).resolves.toBe(false);

        mockDanfe.mockResolvedValue({ NFe: [authorizedNfe({ pdf: Buffer.from('%PDF%').toString('base64') })] });
        await expect(FiscalService.storeFiles('pedido-order-1')).resolves.toBe(true);
      });

      it('the buyer e-mail claim itself requires both stored keys (settle and cron racing)', async () => {
        await FiscalService.notifyBuyerIfAuthorized('doc-1', 'order-1');
        const claimSql = (mockDb.raw.sql as jest.Mock).mock.calls
          .map((call) => (call[0] as string[]).join('?'))
          .find((text) => text.includes('buyerNotifiedAt'));
        expect(claimSql).toContain('"danfeS3Key" IS NOT NULL');
        expect(claimSql).toContain('"xmlS3Key" IS NOT NULL');
      });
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

    function trackedDoc(overrides: Record<string, unknown> = {}) {
      const doc: Record<string, unknown> = {
        id: 'doc-1',
        orderId: 'order-1',
        ref: 'pedido-order-1',
        status: 'PROCESSING',
        supersededById: null,
        emissionRequestedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        ...overrides,
      };
      mockDb.orm.public.FiscalDocument.first.mockResolvedValue(doc);
      return doc;
    }

    function trackWrites(doc: Record<string, unknown>, claim = true) {
      const writes: Array<Record<string, unknown>> = [];
      mockDb.orm.public.FiscalDocument.where = makeWhereMock([
        (q) =>
          'id' in q
            ? chain({
                claim,
                update: async (patch: Record<string, unknown>) => {
                  writes.push(patch);
                  Object.assign(doc, patch);
                  return doc;
                },
              })
            : undefined,
      ]);
      return writes;
    }

    const insufficientBalance = () =>
      new ExternalServiceError('DadosJah.consult HTTP 400', {
        provider: {
          provider: 'DadosJah',
          operation: 'consult',
          status: 400,
          body: '{"message":"Saldo insuficiente para emitir a NF-e."}',
        },
      });

    it('moves a PROCESSING document to ERROR with the provider message and raises one task on a definitive consult failure', async () => {
      const doc = trackedDoc();
      trackWrites(doc);
      mockConsult.mockRejectedValue(insufficientBalance());

      const outcome = await FiscalService.reconcile('pedido-order-1');

      expect(outcome).toBe('error');
      expect(doc.status).toBe('ERROR');
      expect(String(doc.sefazMessage)).toContain('Saldo insuficiente');
      expect(mockDb.orm.public.AdminTask.create).toHaveBeenCalledTimes(1);
    });

    it('surfaces an actionable message when consult returns 400 Nenhuma NFe encontrada past the stuck threshold', async () => {
      const longAgo = new Date(Date.now() - 31 * 60_000).toISOString();
      const doc = trackedDoc({ emissionRequestedAt: longAgo, createdAt: longAgo });
      trackWrites(doc);
      mockConsult.mockRejectedValue(
        new ExternalServiceError('DadosJah.consult HTTP 400', {
          provider: {
            provider: 'DadosJah',
            operation: 'consult',
            status: 400,
            body: JSON.stringify({
              statusCode: 400,
              message: ['Nenhuma NFe encontrada na nossa base de dados.'],
              error: 'Bad Request',
            }),
          },
        }),
      );

      const outcome = await FiscalService.reconcile('pedido-order-1');

      expect(outcome).toBe('error');
      expect(doc.status).toBe('ERROR');
      expect(String(doc.sefazMessage)).toContain('Nenhuma NFe encontrada na nossa base de dados.');
      expect(String(doc.sefazMessage)).not.toBe('Bad Request');
    });

    it('keeps PROCESSING when consult finds no NF-e yet, inside the stuck threshold (emission may be in flight)', async () => {
      const doc = trackedDoc();
      trackWrites(doc);
      mockConsult.mockRejectedValue(
        new ExternalServiceError('DadosJah.consult HTTP 400', {
          provider: {
            provider: 'DadosJah',
            operation: 'consult',
            status: 400,
            body: JSON.stringify({ statusCode: 400, message: ['Nenhuma NFe encontrada na nossa base de dados.'] }),
          },
        }),
      );

      const outcome = await FiscalService.reconcile('pedido-order-1');

      expect(outcome).toBe('pending');
      expect(doc.status).toBe('PROCESSING');
      expect(mockDb.orm.public.AdminTask.create).not.toHaveBeenCalled();
    });

    it.each([
      ['a 503', 503, 'upstream unavailable'],
      ['a 429', 429, 'rate limited'],
      ['a 408', 408, 'timeout'],
    ])('keeps PROCESSING and raises no task on a transient failure (%s)', async (_label, status, body) => {
      const doc = trackedDoc();
      const writes = trackWrites(doc);
      mockConsult.mockRejectedValue(
        new ExternalServiceError('DadosJah.consult failed', {
          provider: { provider: 'DadosJah', operation: 'consult', status, body },
        }),
      );

      const outcome = await FiscalService.reconcile('pedido-order-1');

      expect(outcome).toBe('pending');
      expect(doc.status).toBe('PROCESSING');
      expect(mockDb.orm.public.AdminTask.create).not.toHaveBeenCalled();
      expect(writes).toHaveLength(1); // the attempt is recorded
      expect(JSON.stringify(writes[0])).toContain(String(status));
    });

    it('keeps PROCESSING on a network failure with no HTTP status', async () => {
      const doc = trackedDoc();
      trackWrites(doc);
      mockConsult.mockRejectedValue(new ExternalServiceError('DadosJah.consult failed'));

      expect(await FiscalService.reconcile('pedido-order-1')).toBe('pending');
      expect(doc.status).toBe('PROCESSING');
      expect(mockDb.orm.public.AdminTask.create).not.toHaveBeenCalled();
    });

    it('moves a document with no NF-e body to ERROR once it is past the stuck threshold', async () => {
      const doc = trackedDoc({ emissionRequestedAt: new Date(Date.now() - 2 * 60 * 60_000).toISOString() });
      trackWrites(doc);
      mockConsult.mockResolvedValue({ NFe: [] });

      expect(await FiscalService.reconcile('pedido-order-1')).toBe('error');
      expect(doc.status).toBe('ERROR');
      expect(mockDb.orm.public.AdminTask.create).toHaveBeenCalledTimes(1);
    });

    it('leaves a recent document with no NF-e body PROCESSING and raises no task', async () => {
      const doc = trackedDoc();
      trackWrites(doc);
      mockConsult.mockResolvedValue({ NFe: [] });

      expect(await FiscalService.reconcile('pedido-order-1')).toBe('pending');
      expect(doc.status).toBe('PROCESSING');
      expect(mockDb.orm.public.AdminTask.create).not.toHaveBeenCalled();
    });

    it('is a no-op for a document already in ERROR (no consult, no second task)', async () => {
      trackedDoc({ status: 'ERROR' });

      expect(await FiscalService.reconcile('pedido-order-1')).toBe('noop');
      expect(mockConsult).not.toHaveBeenCalled();
      expect(mockDb.orm.public.AdminTask.create).not.toHaveBeenCalled();
    });

    it('does nothing when a duplicate result loses the claim (cron and lazy reconcile racing)', async () => {
      const doc = trackedDoc();
      trackWrites(doc, false);
      mockConsult.mockRejectedValue(insufficientBalance());

      expect(await FiscalService.reconcile('pedido-order-1')).toBe('noop');
      expect(mockDb.orm.public.AdminTask.create).not.toHaveBeenCalled();
    });

    it('does not reconcile a document a manual NF-e already superseded', async () => {
      trackedDoc({ supersededById: 'manual-doc' });

      expect(await FiscalService.reconcile('pedido-order-1')).toBe('noop');
      expect(mockConsult).not.toHaveBeenCalled();
    });

    it('does not overwrite when the provider authorizes after the claim was lost to a manual attach', async () => {
      const doc = trackedDoc();
      trackWrites(doc, false);
      mockConsult.mockResolvedValue({
        NFe: [{ idExternal: 'pedido-order-1', cStat: '100', xMotivo: 'Autorizado', chDfe: 'chave-late', nProt: 'p', nNF: '1', serie: '1' }],
      });

      expect(await FiscalService.reconcile('pedido-order-1')).toBe('noop');
      expect(doc.chave).toBeUndefined();
      expect(mockPutObject).not.toHaveBeenCalled();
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

  describe('attachManualNfe after a failed emission', () => {
    const manualChave = `${'4'.repeat(43)}8`; // valid check digit
    const manualXml = Buffer.from(
      `<nfeProc versao="4.00"><NFe><infNFe Id="NFe${manualChave}" versao="4.00"><ide><mod>55</mod><nNF>11</nNF><serie>1</serie><tpAmb>2</tpAmb></ide><emit><CNPJ>11222333000181</CNPJ></emit><dest><CPF>12345678909</CPF></dest><total><ICMSTot><vNF>95.00</vNF></ICMSTot></total></infNFe></NFe><protNFe versao="4.00"><infProt><cStat>100</cStat><nProt>135260000012346</nProt><chNFe>${manualChave}</chNFe></infProt></protNFe></nfeProc>`,
      'utf8',
    );
    const manualPdf = Buffer.from(`%PDF-1.4\n%chave ${manualChave}\n%%EOF`, 'utf8');

    function attachSetup(active: Record<string, unknown>, claim = true) {
      mockDb.orm.public.Order.where.mockReturnValue(chain({ first: orderFixture({ status: 'PAYMENT_APPROVED' }) }));
      const writes: Array<Record<string, unknown>> = [];
      mockDb.orm.public.FiscalDocument.where = makeWhereMock([
        (q) => ('orderId' in q ? chain({ all: [active] }) : undefined),
        (q) =>
          'id' in q
            ? chain({
                claim,
                update: async (patch: Record<string, unknown>) => {
                  writes.push(patch);
                  return patch;
                },
              })
            : undefined,
      ]);
      mockDb.orm.public.FiscalDocument.first.mockResolvedValue(null);
      mockDb.orm.public.FiscalDocument.create.mockImplementation(async (data: Record<string, unknown>) => data);
      mockPutObject.mockResolvedValue(undefined);
      return writes;
    }

    const failedDoc = (overrides: Record<string, unknown> = {}) => ({
      id: 'doc-1',
      orderId: 'order-1',
      ref: 'pedido-order-1',
      status: 'ERROR',
      supersededById: null,
      emissionRequestedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      ...overrides,
    });
    const twoHoursAgo = () => new Date(Date.now() - 2 * 60 * 60_000).toISOString();

    it('accepts the attach after an ERROR document and supersedes it', async () => {
      const writes = attachSetup(failedDoc());

      const { fiscalDocument } = await FiscalService.attachManualNfe('order-1', { xml: manualXml, danfePdf: manualPdf });

      expect(fiscalDocument.status).toBe('AUTHORIZED');
      expect(writes.some((w) => w.supersededById === fiscalDocument.id)).toBe(true);
    });

    it('accepts the attach over a PROCESSING document stuck past the threshold and closes it, so a late provider result cannot overwrite', async () => {
      const writes = attachSetup(failedDoc({ status: 'PROCESSING', emissionRequestedAt: twoHoursAgo() }));

      const { fiscalDocument } = await FiscalService.attachManualNfe('order-1', { xml: manualXml, danfePdf: manualPdf });

      expect(fiscalDocument.source).toBe('MANUAL');
      expect(writes.some((w) => w.status === 'ERROR')).toBe(true);
      expect(writes.some((w) => w.supersededById === fiscalDocument.id)).toBe(true);
    });

    // fix-manual-nfe-chave-check-digit: `manualChave` ends in its valid check digit (8); the same digits with a
    // 4 as 44th digit are the wrong-digit chave.
    describe('a chave whose check digit is wrong', () => {
      const wrongChave = '4'.repeat(44);
      const wrongXml = Buffer.from(manualXml.toString('utf8').split(manualChave).join(wrongChave), 'utf8');
      const wrongPdf = Buffer.from(`%PDF-1.4\n%chave ${wrongChave}\n%%EOF`, 'utf8');
      const SENTENCE =
        'A chave de acesso da NF-e não é válida (o dígito verificador não confere). Confira se o arquivo XML é o da nota certa.';

      it('is refused on attach with the fixed sentence, nothing is stored, and a second attempt is refused the same way', async () => {
        attachSetup(failedDoc());

        const first = await FiscalService.attachManualNfe('order-1', { xml: wrongXml, danfePdf: wrongPdf }).catch((e: unknown) => e);
        const second = await FiscalService.attachManualNfe('order-1', { xml: wrongXml, danfePdf: wrongPdf }).catch((e: unknown) => e);

        for (const err of [first, second]) {
          expect(err).toBeInstanceOf(ValidationError);
          expect((err as ValidationError).message).toBe(SENTENCE);
        }
        expect(mockDb.orm.public.FiscalDocument.create).not.toHaveBeenCalled();
        expect(mockPutObject).not.toHaveBeenCalled();
      });

      it('is refused on replace with the fixed sentence and writes no document', async () => {
        const existing = {
          id: 'doc-old',
          orderId: 'order-1',
          ref: `manual-${manualChave}`,
          status: 'AUTHORIZED',
          source: 'MANUAL',
          chave: manualChave,
          supersededById: null,
          createdAt: new Date().toISOString(),
        };
        attachSetup(existing);
        mockDb.orm.public.Shipment.where.mockReturnValue(chain({ first: null }));

        const err = await FiscalService.replaceManualNfe('order-1', { xml: wrongXml, danfePdf: wrongPdf }).catch((e: unknown) => e);

        expect(err).toBeInstanceOf(ValidationError);
        expect((err as ValidationError).message).toBe(SENTENCE);
        expect(mockDb.orm.public.FiscalDocument.create).not.toHaveBeenCalled();
        expect(mockPutObject).not.toHaveBeenCalled();
      });

      it('never repeats any part of the chave or of the XML beyond the fixed sentence', async () => {
        attachSetup(failedDoc());

        const err = await FiscalService.attachManualNfe('order-1', { xml: wrongXml, danfePdf: wrongPdf }).catch((e: unknown) => e);

        const text = JSON.stringify({ message: (err as ValidationError).message, details: (err as ValidationError & { details?: unknown }).details });
        expect(text).not.toMatch(/\d{6}/);
        expect(text).not.toContain('135260000012346');
      });
    });

    it('still refuses a recent PROCESSING document (the provider may yet authorize it)', async () => {
      attachSetup(failedDoc({ status: 'PROCESSING' }));

      await expect(FiscalService.attachManualNfe('order-1', { xml: manualXml, danfePdf: manualPdf })).rejects.toThrow(ConflictError);
      expect(mockDb.orm.public.FiscalDocument.create).not.toHaveBeenCalled();
    });

    it('refuses with a conflict and creates nothing when the provider authorized the stuck document first', async () => {
      attachSetup(failedDoc({ status: 'PROCESSING', emissionRequestedAt: twoHoursAgo() }), false);

      await expect(FiscalService.attachManualNfe('order-1', { xml: manualXml, danfePdf: manualPdf })).rejects.toThrow(ConflictError);
      expect(mockDb.orm.public.FiscalDocument.create).not.toHaveBeenCalled();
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

  describe('envelope encryption at rest (fiscal-docs-envelope-encryption)', () => {
    const manualChave = `${'3'.repeat(43)}6`; // valid check digit
    const manualXml = Buffer.from(
      `<nfeProc versao="4.00"><NFe><infNFe Id="NFe${manualChave}" versao="4.00"><ide><mod>55</mod><nNF>10</nNF><serie>1</serie><tpAmb>2</tpAmb></ide><emit><CNPJ>11222333000181</CNPJ></emit><dest><CPF>12345678909</CPF></dest><total><ICMSTot><vNF>95.00</vNF></ICMSTot></total></infNFe></NFe><protNFe versao="4.00"><infProt><cStat>100</cStat><nProt>135260000012345</nProt><chNFe>${manualChave}</chNFe></infProt></protNFe></nfeProc>`,
      'utf8',
    );
    const manualPdf = Buffer.from(`%PDF-1.4\n%chave ${manualChave}\n%%EOF`, 'utf8');

    it('encrypts provider XML and DANFE before putObject and records key-version metadata', async () => {
      const plainXml = Buffer.from('<nfeProc>provider-xml</nfeProc>', 'utf8');
      const plainPdf = Buffer.from('%PDF-1.4 provider danfe', 'utf8');
      const doc: Record<string, unknown> = {
        id: 'doc-1',
        orderId: 'order-1',
        ref: 'pedido-order-1',
        status: 'AUTHORIZED',
        chave: 'chave-1',
      };
      mockDb.orm.public.FiscalDocument.first.mockResolvedValue(doc);
      mockDb.orm.public.FiscalDocument.where = makeWhereMock([
        (q) => ('id' in q ? chain({ update: async (patch: Record<string, unknown>) => Object.assign(doc, patch) }) : undefined),
      ]);
      mockConsult.mockResolvedValue({
        NFe: [
          {
            idExternal: 'pedido-order-1',
            cStat: '100',
            chDfe: 'chave-1',
            xml: plainXml.toString('base64'),
            pdf: plainPdf.toString('base64'),
          },
        ],
      });
      mockPutObject.mockResolvedValue(undefined);

      await FiscalService.storeFiles('pedido-order-1');

      expect(mockPutObject).toHaveBeenCalledTimes(2);
      const [xmlCall, pdfCall] = mockPutObject.mock.calls as Array<[string, Buffer, string, { metadata?: Record<string, string> }]>;
      expect(xmlCall[0]).toBe('nfe/chave-1.xml');
      expect(xmlCall[1].equals(plainXml)).toBe(false);
      expect(xmlCall[1].toString('utf8')).not.toContain('provider-xml');
      expect(xmlCall[3]?.metadata?.['key-version']).toBe('v1');
      expect(decryptFiscalDoc(xmlCall[1], 'v1', `v1:${TEST_KEY_V1}`)).toEqual(plainXml);

      expect(pdfCall[0]).toBe('nfe/chave-1.pdf');
      expect(pdfCall[1].equals(plainPdf)).toBe(false);
      expect(pdfCall[3]?.metadata?.['key-version']).toBe('v1');
      expect(decryptFiscalDoc(pdfCall[1], 'v1', `v1:${TEST_KEY_V1}`)).toEqual(plainPdf);
    });

    it('encrypts manual attach XML and DANFE before putObject with key-version metadata', async () => {
      const paidOrder = orderFixture({ status: 'PAYMENT_APPROVED' });
      mockDb.orm.public.Order.where.mockReturnValue(chain({ first: paidOrder }));
      mockDb.orm.public.FiscalDocument.where.mockReturnValue(chain({ all: [] }));
      mockDb.orm.public.FiscalDocument.first.mockResolvedValue(null);
      mockDb.orm.public.FiscalDocument.create.mockImplementation(async (data: Record<string, unknown>) => data);
      mockPutObject.mockResolvedValue(undefined);

      await FiscalService.attachManualNfe('order-1', { xml: manualXml, danfePdf: manualPdf });

      expect(mockPutObject).toHaveBeenCalledTimes(2);
      const [xmlCall, pdfCall] = mockPutObject.mock.calls as Array<[string, Buffer, string, { metadata?: Record<string, string> }]>;
      expect(xmlCall[1].equals(manualXml)).toBe(false);
      expect(xmlCall[1].toString('utf8')).not.toContain('<nfeProc');
      expect(xmlCall[3]?.metadata?.['key-version']).toBe('v1');
      expect(decryptFiscalDoc(xmlCall[1], 'v1', `v1:${TEST_KEY_V1}`)).toEqual(manualXml);

      expect(pdfCall[1].equals(manualPdf)).toBe(false);
      expect(pdfCall[1].toString('utf8')).not.toContain('%PDF-1.4');
      expect(pdfCall[3]?.metadata?.['key-version']).toBe('v1');
      expect(decryptFiscalDoc(pdfCall[1], 'v1', `v1:${TEST_KEY_V1}`)).toEqual(manualPdf);
    });

    it('decrypts a stored object encrypted with an older key version after key rotation', async () => {
      const plainXml = Buffer.from('<nfeProc>old-v1</nfeProc>', 'utf8');
      const encryptedOld = encryptFiscalDoc(plainXml, `v1:${TEST_KEY_V1}`);
      process.env.FISCAL_DOCS_ENCRYPTION_KEYS = `v1:${TEST_KEY_V1},v2:${TEST_KEY_V2}`;
      mockGetObjectWithMetadata.mockResolvedValue({
        body: encryptedOld.body,
        metadata: { 'key-version': 'v1' },
      });

      const decrypted = await FiscalService.readEncryptedFile('nfe/old.xml');
      expect(decrypted).toEqual(plainXml);
    });

    it('authorizedDanfeUrl returns the decrypting customer route instead of a presigned URL', async () => {
      mockDb.orm.public.FiscalDocument.where.mockReturnValue(
        chain({
          all: [
            {
              id: 'doc-1',
              orderId: 'order-1',
              ref: 'pedido-order-1',
              status: 'AUTHORIZED',
              danfeS3Key: 'nfe/chave-1.pdf',
              danfeUrl: null,
              supersededById: null,
              createdAt: '2026-01-01T00:00:00.000Z',
            },
          ],
        }),
      );

      const url = await FiscalService.authorizedDanfeUrl('order-1');
      expect(url).toBe('/api/orders/order-1/danfe');
    });

    it('getCustomerDanfeDownload decrypts the DANFE for the owning shipped order and rejects another customer with 404', async () => {
      const plainPdf = Buffer.from('%PDF-1.4 customer-danfe', 'utf8');
      const encrypted = encryptFiscalDoc(plainPdf, `v1:${TEST_KEY_V1}`);

      mockDb.orm.public.Order.where.mockReturnValue(
        chain({ first: { id: 'order-1', userId: 'owner-1', status: 'SHIPPED' } }),
      );
      mockDb.orm.public.FiscalDocument.where.mockReturnValue(
        chain({
          all: [
            {
              id: 'doc-1',
              orderId: 'order-1',
              ref: 'pedido-order-1',
              status: 'AUTHORIZED',
              chave: 'chave-1',
              danfeS3Key: 'nfe/chave-1.pdf',
              supersededById: null,
              createdAt: '2026-01-01T00:00:00.000Z',
            },
          ],
        }),
      );
      mockGetObjectWithMetadata.mockResolvedValue({
        body: encrypted.body,
        metadata: { 'key-version': 'v1' },
      });

      await expect(FiscalService.getCustomerDanfeDownload('intruder-2', 'order-1')).rejects.toThrow(NotFoundError);

      const file = await FiscalService.getCustomerDanfeDownload('owner-1', 'order-1');
      expect(file.body).toEqual(plainPdf);
      expect(file.contentType).toBe('application/pdf');
    });

    it('getCustomerDanfeDownload and getCustomerXmlDownload work for paid pre-shipping orders (PAYMENT_APPROVED) and reject unpaid/cancelled', async () => {
      const plainPdf = Buffer.from('%PDF-1.4 presale', 'utf8');
      const plainXml = Buffer.from('<nfeProc>presale</nfeProc>', 'utf8');
      const encPdf = encryptFiscalDoc(plainPdf, `v1:${TEST_KEY_V1}`);
      const encXml = encryptFiscalDoc(plainXml, `v1:${TEST_KEY_V1}`);

      mockDb.orm.public.FiscalDocument.where.mockReturnValue(
        chain({
          all: [
            {
              id: 'doc-1',
              orderId: 'order-1',
              status: 'AUTHORIZED',
              chave: 'chave-1',
              danfeS3Key: 'nfe/chave-1.pdf',
              xmlS3Key: 'nfe/chave-1.xml',
              supersededById: null,
              createdAt: '2026-01-01T00:00:00.000Z',
            },
          ],
        }),
      );

      mockDb.orm.public.Order.where.mockReturnValue(chain({ first: { id: 'order-1', userId: 'owner-1', status: 'PAYMENT_APPROVED' } }));
      mockGetObjectWithMetadata.mockResolvedValueOnce({ body: encPdf.body, metadata: { 'key-version': 'v1' } });
      expect((await FiscalService.getCustomerDanfeDownload('owner-1', 'order-1')).body).toEqual(plainPdf);

      mockGetObjectWithMetadata.mockResolvedValueOnce({ body: encXml.body, metadata: { 'key-version': 'v1' } });
      const xmlFile = await FiscalService.getCustomerXmlDownload('owner-1', 'order-1');
      expect(xmlFile.body).toEqual(plainXml);
      expect(xmlFile.contentType).toBe('application/xml');

      mockDb.orm.public.Order.where.mockReturnValue(chain({ first: { id: 'order-1', userId: 'owner-1', status: 'CANCELLED' } }));
      await expect(FiscalService.getCustomerXmlDownload('owner-1', 'order-1')).rejects.toThrow(NotFoundError);
    });
  });

  describe('buyer email on NF-e authorization (nfe-authorized-emails-buyer)', () => {
    const manualChave = `${'5'.repeat(43)}0`; // valid check digit
    const otherChave = `${'6'.repeat(43)}1`; // valid check digit
    const buildManualXml = (chave: string) =>
      Buffer.from(
        `<nfeProc versao="4.00"><NFe><infNFe Id="NFe${chave}" versao="4.00"><ide><mod>55</mod><nNF>11</nNF><serie>1</serie><tpAmb>2</tpAmb></ide><emit><CNPJ>11222333000181</CNPJ></emit><dest><CPF>12345678909</CPF></dest><total><ICMSTot><vNF>95.00</vNF></ICMSTot></total></infNFe></NFe><protNFe versao="4.00"><infProt><cStat>100</cStat><nProt>135260000012346</nProt><chNFe>${chave}</chNFe></infProt></protNFe></nfeProc>`,
        'utf8',
      );
    const buildManualPdf = (chave: string) => Buffer.from(`%PDF-1.4\n%chave ${chave}\n%%EOF`, 'utf8');

    it('emails the buyer once on attachManualNfe', async () => {
      mockDb.orm.public.Order.where.mockReturnValue(chain({ first: orderFixture({ status: 'PAYMENT_APPROVED' }) }));
      mockDb.orm.public.FiscalDocument.where.mockReturnValue(chain({ all: [] }));
      mockDb.orm.public.FiscalDocument.first.mockResolvedValue(null);
      mockDb.orm.public.FiscalDocument.create.mockImplementation(async (data: Record<string, unknown>) => data);
      mockPutObject.mockResolvedValue(undefined);

      await FiscalService.attachManualNfe('order-1', {
        xml: buildManualXml(manualChave),
        danfePdf: buildManualPdf(manualChave),
      });

      expect(mockSendNfeAuthorizedEmail).toHaveBeenCalledTimes(1);
      expect(mockSendNfeAuthorizedEmail).toHaveBeenCalledWith('order-1');
    });

    it('emails the buyer once for the replacement document on replaceManualNfe with a new chave', async () => {
      const existingDoc = {
        id: 'doc-old',
        orderId: 'order-1',
        ref: `manual-${manualChave}`,
        status: 'AUTHORIZED',
        source: 'MANUAL',
        chave: manualChave,
        supersededById: null,
        buyerNotifiedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
      };
      mockDb.orm.public.Order.where.mockReturnValue(chain({ first: orderFixture({ status: 'PAYMENT_APPROVED' }) }));
      mockDb.orm.public.Shipment.where.mockReturnValue(chain({ first: null }));
      mockDb.orm.public.FiscalDocument.where = makeWhereMock([
        (q) => ('orderId' in q ? chain({ all: [existingDoc] }) : undefined),
        (q) => ('id' in q ? chain({ update: async (patch: Record<string, unknown>) => Object.assign(existingDoc, patch) }) : undefined),
      ]);
      mockDb.orm.public.FiscalDocument.first.mockResolvedValue(null);
      mockDb.orm.public.FiscalDocument.create.mockImplementation(async (data: Record<string, unknown>) => data);
      mockPutObject.mockResolvedValue(undefined);

      await FiscalService.replaceManualNfe('order-1', {
        xml: buildManualXml(otherChave),
        danfePdf: buildManualPdf(otherChave),
      });

      expect(mockSendNfeAuthorizedEmail).toHaveBeenCalledTimes(1);
      expect(mockSendNfeAuthorizedEmail).toHaveBeenCalledWith('order-1');
    });

    it('sends nothing on replaceManualNfe with the same chave when buyerNotifiedAt is already claimed, and retries once when cleared', async () => {
      const existingDoc = {
        id: 'doc-old',
        orderId: 'order-1',
        ref: `manual-${manualChave}`,
        status: 'AUTHORIZED',
        source: 'MANUAL',
        chave: manualChave,
        supersededById: null,
        createdAt: new Date().toISOString(),
      };
      mockDb.orm.public.Order.where.mockReturnValue(chain({ first: orderFixture({ status: 'PAYMENT_APPROVED' }) }));
      mockDb.orm.public.Shipment.where.mockReturnValue(chain({ first: null }));
      mockDb.orm.public.FiscalDocument.where = makeWhereMock([
        (q) => ('orderId' in q ? chain({ all: [existingDoc] }) : undefined),
        (q) =>
          'id' in q
            ? chain({
                first: existingDoc,
                update: async (patch: Record<string, unknown>) => Object.assign(existingDoc, patch),
              })
            : undefined,
      ]);
      mockPutObject.mockResolvedValue(undefined);

      // First replace with same chave: claim loses (already notified) -> no email.
      mockRuntimeQuery.mockImplementationOnce(async function* () {});
      await FiscalService.replaceManualNfe('order-1', {
        xml: buildManualXml(manualChave),
        danfePdf: buildManualPdf(manualChave),
      });
      expect(mockSendNfeAuthorizedEmail).not.toHaveBeenCalled();

      // Retry after a cleared claim: claim succeeds -> sends once.
      mockRuntimeQuery.mockImplementationOnce(async function* () {
        yield { id: 'doc-old' };
      });
      await FiscalService.replaceManualNfe('order-1', {
        xml: buildManualXml(manualChave),
        danfePdf: buildManualPdf(manualChave),
      });
      expect(mockSendNfeAuthorizedEmail).toHaveBeenCalledTimes(1);
      expect(mockSendNfeAuthorizedEmail).toHaveBeenCalledWith('order-1');
    });

    it('sends nothing when reconcile resolves to AUTHORIZATION_ERROR', async () => {
      const doc: Record<string, unknown> = {
        id: 'doc-1',
        orderId: 'order-1',
        ref: 'pedido-order-1',
        status: 'PROCESSING',
      };
      mockDb.orm.public.FiscalDocument.first.mockResolvedValue(doc);
      mockDb.orm.public.FiscalDocument.where = makeWhereMock([
        (q) => ('id' in q ? chain({ update: async (patch: Record<string, unknown>) => Object.assign(doc, patch) }) : undefined),
      ]);
      mockConsult.mockResolvedValue({
        NFe: [{ idExternal: 'pedido-order-1', cStat: '204', xMotivo: 'Rejeição: duplicidade', chDfe: '' }],
      });

      const outcome = await FiscalService.reconcile('pedido-order-1');
      expect(outcome).toBe('rejected');
      expect(mockSendNfeAuthorizedEmail).not.toHaveBeenCalled();
    });

    it('sends nothing when the conditional claim loses (buyerNotifiedAt already set)', async () => {
      const doc: Record<string, unknown> = {
        id: 'doc-1',
        orderId: 'order-1',
        ref: 'pedido-order-1',
        status: 'PROCESSING',
        chave: null,
      };
      mockDb.orm.public.Order.where.mockReturnValue(chain({ first: orderFixture({ status: 'PAYMENT_APPROVED' }) }));
      mockDb.orm.public.FiscalDocument.first.mockResolvedValue(doc);
      mockDb.orm.public.FiscalDocument.where = makeWhereMock([
        (q) => ('id' in q ? chain({ update: async (patch: Record<string, unknown>) => Object.assign(doc, patch) }) : undefined),
      ]);
      mockConsult.mockResolvedValue({
        NFe: [{ idExternal: 'pedido-order-1', cStat: '100', chDfe: 'chave-1', nProt: 'p', nNF: '1', serie: '1' }],
      });
      mockPutObject.mockResolvedValue(undefined);
      // Empty query result = conditional UPDATE ... WHERE "buyerNotifiedAt" IS NULL matched 0 rows.
      mockRuntimeQuery.mockImplementation(async function* () {
        // yields nothing
      });

      const outcome = await FiscalService.reconcile('pedido-order-1');

      expect(outcome).toBe('authorized');
      expect(mockSendNfeAuthorizedEmail).not.toHaveBeenCalled();
    });

    it.each(['AWAITING_PAYMENT', 'CANCELLED', 'REPLACED'])(
      'sends nothing and does not claim when order status is %s',
      async (status) => {
        mockDb.orm.public.Order.where.mockReturnValue(chain({ first: orderFixture({ status }) }));
        const claimed = await FiscalService.notifyBuyerIfAuthorized('doc-1', 'order-1');
        expect(claimed).toBe(false);
        expect(mockSendNfeAuthorizedEmail).not.toHaveBeenCalled();
      },
    );

    it('logs, clears buyerNotifiedAt, raises one AdminTask, and keeps AUTHORIZED when email sending fails', async () => {
      const docUpdates: Array<Record<string, unknown>> = [];
      mockDb.orm.public.Order.where.mockReturnValue(chain({ first: orderFixture({ status: 'PAYMENT_APPROVED' }) }));
      mockDb.orm.public.FiscalDocument.where = makeWhereMock([
        (q) =>
          'id' in q
            ? chain({
                update: async (patch: Record<string, unknown>) => {
                  docUpdates.push(patch);
                  return patch;
                },
              })
            : undefined,
      ]);
      mockSendNfeAuthorizedEmail.mockRejectedValueOnce(new ExternalServiceError('Brevo 500'));
      const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

      const sent = await FiscalService.notifyBuyerIfAuthorized('doc-1', 'order-1');

      expect(sent).toBe(false);
      expect(errorSpy).toHaveBeenCalled();
      expect(docUpdates.some((u) => u.buyerNotifiedAt === null && u.retryCount === 1)).toBe(true);
      expect(mockDb.orm.public.AdminTask.create).toHaveBeenCalledTimes(1);
      expect(mockDb.orm.public.AdminTask.create).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'NFE_EMISSION_FAILED',
          orderId: 'order-1',
          fiscalDocumentId: 'doc-1',
        }),
      );
      errorSpy.mockRestore();
    });
  });
});
