/**
 * `fix-nfe-authorized-error-flip`: an NF-e the provider authorized must never end as `ERROR` because
 * of our own failure handling, an uncertain provider failure, a reconcile racing the emission, or a
 * re-emission that did not look first. `jest` isn't an ambient global in this suite, so provider
 * calls are patched directly and restored after each test.
 */
import crypto from 'crypto';
import { db } from '@/prisma/db';
import { ConflictError, ExternalServiceError, ValidationError } from '@/lib/errors';
import { DadosJahService } from '@/services/fiscal/dados-jah.service';
import { FiscalService } from '@/services/fiscal/fiscal.service';
import { NFE_STUCK_AFTER_MINUTES } from '@/services/fiscal/nfe-stuck';
import { configureFiscalStore, seedFiscalOrder } from './fixtures/fiscalOrder';

const restores: Array<() => void> = [];

/** Replaces `target[key]` for one test; `afterEach` puts the original back. */
function patch<T extends object, K extends keyof T>(target: T, key: K, value: T[K]): void {
  const original = target[key];
  target[key] = value;
  restores.push(() => {
    target[key] = original;
  });
}

beforeAll(() => {
  process.env.MOCK_DADOSJAH = '1';
});

afterAll(() => {
  delete process.env.MOCK_DADOSJAH;
});

beforeEach(async () => {
  await configureFiscalStore();
  const originalError = console.error;
  console.error = () => {};
  restores.push(() => {
    console.error = originalError;
  });
});

afterEach(() => {
  while (restores.length > 0) restores.pop()!();
});

function authorizedNfe(idExternal: string) {
  return {
    idExternal,
    idDfe: `dfe-${idExternal}`,
    nNF: '1',
    serie: '1',
    chDfe: `chave-${idExternal}`,
    cStat: '100',
    xMotivo: 'Autorizado o uso da NF-e',
    nProt: `prot-${idExternal}`,
    xml: '<nfeProc mock="true"></nfeProc>',
    pdf: 'JVBERi1tb2NrLWRhbmZl',
  };
}

function refOf(payload: Record<string, unknown>): string {
  return String((payload.NFe as Array<{ idExternal: string }>)[0]!.idExternal);
}

function providerError(status: number | undefined, message = 'Falha ao contatar a Dados Jah.', body?: string) {
  return new ExternalServiceError(message, {
    provider: {
      provider: 'DadosJah',
      operation: 'emit',
      ...(status === undefined ? {} : { status }),
      ...(body === undefined ? {} : { body }),
    },
  });
}

function noNfeYet() {
  return new ExternalServiceError('DadosJah.consult HTTP 400', {
    provider: {
      provider: 'DadosJah',
      operation: 'consult',
      status: 400,
      body: JSON.stringify({ statusCode: 400, message: ['Nenhuma NFe encontrada na nossa base de dados.'], error: 'Bad Request' }),
    },
  });
}

async function documents(orderId: string) {
  return db.orm.public.FiscalDocument.where({ orderId }).all();
}

async function seedDocument(orderId: string, overrides: Record<string, unknown>): Promise<string> {
  const id = crypto.randomUUID();
  await db.orm.public.FiscalDocument.create({
    id,
    orderId,
    ref: `pedido-${orderId}`,
    status: 'ERROR',
    emissionRequestedAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  });
  return id;
}

describe('fix-nfe-authorized-error-flip (DB integration)', () => {
  it('keeps an authorized NF-e AUTHORIZED when our own work after the answer throws', async () => {
    const orderId = await seedFiscalOrder();
    patch(DadosJahService, 'emit', (async (payload: Record<string, unknown>) => ({
      NFe: [authorizedNfe(refOf(payload))],
    })) as typeof DadosJahService.emit);
    patch(FiscalService, 'notifyBuyerIfAuthorized', (async (): Promise<boolean> => {
      throw new Error('mailer down');
    }) as typeof FiscalService.notifyBuyerIfAuthorized);

    const result = await FiscalService.emitForOrder(orderId);

    expect(result?.status).toBe('AUTHORIZED');
    const [doc] = await documents(orderId);
    expect(doc?.status).toBe('AUTHORIZED');
    expect(doc?.chave).toBe(`chave-pedido-${orderId}`);
  });

  it('keeps the document PROCESSING when the emission outcome is unknown, and still reports the failure', async () => {
    const orderId = await seedFiscalOrder();
    patch(DadosJahService, 'emit', (async () => {
      throw providerError(undefined);
    }) as typeof DadosJahService.emit);

    await expect(FiscalService.emitForOrder(orderId)).rejects.toBeInstanceOf(ExternalServiceError);

    const [doc] = await documents(orderId);
    expect(doc?.status).toBe('PROCESSING');
  });

  it('keeps the document PROCESSING on a provider server error (5xx)', async () => {
    const orderId = await seedFiscalOrder();
    patch(DadosJahService, 'emit', (async () => {
      throw providerError(503);
    }) as typeof DadosJahService.emit);

    await expect(FiscalService.emitForOrder(orderId)).rejects.toBeInstanceOf(ExternalServiceError);

    const [doc] = await documents(orderId);
    expect(doc?.status).toBe('PROCESSING');
  });

  it('ends in ERROR when the provider refuses the emission outright (4xx)', async () => {
    const orderId = await seedFiscalOrder();
    patch(DadosJahService, 'emit', (async () => {
      throw providerError(422, 'Saldo insuficiente', JSON.stringify({ message: 'Saldo insuficiente' }));
    }) as typeof DadosJahService.emit);

    await expect(FiscalService.emitForOrder(orderId)).rejects.toBeInstanceOf(ExternalServiceError);

    const [doc] = await documents(orderId);
    expect(doc?.status).toBe('ERROR');
  });

  it('a reconcile during the emission (admin opens the order) does not fail it; the authorized answer wins', async () => {
    const orderId = await seedFiscalOrder();
    patch(DadosJahService, 'consult', (async () => {
      throw noNfeYet();
    }) as typeof DadosJahService.consult);
    let reconcileOutcome: string | null = null;
    patch(DadosJahService, 'emit', (async (payload: Record<string, unknown>) => {
      const ref = refOf(payload);
      reconcileOutcome = await FiscalService.reconcile(ref); // the admin GET while SEFAZ is answering
      return { NFe: [authorizedNfe(ref)] };
    }) as typeof DadosJahService.emit);

    await FiscalService.emitForOrder(orderId);

    expect(reconcileOutcome).toBe('pending');
    const [doc] = await documents(orderId);
    expect(doc?.status).toBe('AUTHORIZED');
  });

  it('a consult with no NF-e fails the document once it is past the stuck threshold', async () => {
    const orderId = await seedFiscalOrder();
    const old = new Date(Date.now() - (NFE_STUCK_AFTER_MINUTES + 1) * 60_000);
    await seedDocument(orderId, { status: 'PROCESSING', emissionRequestedAt: old, createdAt: old });
    patch(DadosJahService, 'consult', (async () => {
      throw noNfeYet();
    }) as typeof DadosJahService.consult);

    expect(await FiscalService.reconcile(`pedido-${orderId}`)).toBe('error');
    const [doc] = await documents(orderId);
    expect(doc?.status).toBe('ERROR');
  });

  it('re-emission after ERROR first asks about the old reference: authorized there means settle it and refuse', async () => {
    const orderId = await seedFiscalOrder();
    const oldId = await seedDocument(orderId, { status: 'ERROR' });
    let emits = 0;
    patch(DadosJahService, 'emit', (async () => {
      emits += 1;
      return { idBatch: 'never' };
    }) as typeof DadosJahService.emit);
    // MOCK_DADOSJAH's consult reports every reference as authorized.

    await expect(FiscalService.emitForOrder(orderId)).rejects.toBeInstanceOf(ConflictError);

    expect(emits).toBe(0);
    const docs = await documents(orderId);
    expect(docs).toHaveLength(1);
    expect(docs[0]?.id).toBe(oldId);
    expect(docs[0]?.status).toBe('AUTHORIZED');
  });

  it('re-emission after ERROR is refused while the old reference cannot be checked', async () => {
    const orderId = await seedFiscalOrder();
    await seedDocument(orderId, { status: 'ERROR' });
    let emits = 0;
    patch(DadosJahService, 'emit', (async () => {
      emits += 1;
      return { idBatch: 'never' };
    }) as typeof DadosJahService.emit);
    patch(DadosJahService, 'consult', (async () => {
      throw providerError(undefined);
    }) as typeof DadosJahService.consult);

    await expect(FiscalService.emitForOrder(orderId)).rejects.toBeInstanceOf(ExternalServiceError);

    expect(emits).toBe(0);
    const docs = await documents(orderId);
    expect(docs).toHaveLength(1);
    expect(docs[0]?.status).toBe('ERROR');
  });

  it('two simultaneous re-emissions (double click) call the provider once and refuse the second', async () => {
    const orderId = await seedFiscalOrder();
    await seedDocument(orderId, { status: 'AUTHORIZATION_ERROR' });
    // The re-emission guard asks about the old reference first: the provider has nothing under it.
    patch(DadosJahService, 'consult', (async () => {
      throw noNfeYet();
    }) as typeof DadosJahService.consult);
    let emits = 0;
    patch(DadosJahService, 'emit', (async () => {
      emits += 1;
      await new Promise((resolve) => setTimeout(resolve, 150));
      return { idBatch: 'batch-1' };
    }) as typeof DadosJahService.emit);

    const results = await Promise.allSettled([FiscalService.emitForOrder(orderId), FiscalService.emitForOrder(orderId)]);

    // The loser either sees the winner's document (a no-op) or collides on its reference (409), never a 500.
    expect(emits).toBe(1);
    for (const r of results) {
      if (r.status === 'rejected') expect(r.reason).toBeInstanceOf(ConflictError);
    }
    expect(await documents(orderId)).toHaveLength(2);
  });

  it('the cron and the admin page reconciling the same document at once apply the result once', async () => {
    const orderId = await seedFiscalOrder();
    const old = new Date(Date.now() - 5 * 60_000);
    await seedDocument(orderId, { status: 'PROCESSING', emissionRequestedAt: old, createdAt: old });
    let notified = 0;
    patch(FiscalService, 'notifyBuyerIfAuthorized', (async () => {
      notified += 1;
      return true;
    }) as typeof FiscalService.notifyBuyerIfAuthorized);

    const outcomes = await Promise.all([
      FiscalService.reconcile(`pedido-${orderId}`),
      FiscalService.reconcile(`pedido-${orderId}`),
    ]);

    expect([...outcomes].sort()).toEqual(['authorized', 'noop']);
    expect(notified).toBe(1);
    const [doc] = await documents(orderId);
    expect(doc?.status).toBe('AUTHORIZED');
  });

  describe('code-review findings (high)', () => {
    function blockEmit(): { count: () => number } {
      let emits = 0;
      patch(DadosJahService, 'emit', (async () => {
        emits += 1;
        return { idBatch: 'never' };
      }) as typeof DadosJahService.emit);
      return { count: () => emits };
    }

    it('re-emission is refused when the consult of the old reference fails with any 4xx other than "not found"', async () => {
      const orderId = await seedFiscalOrder();
      await seedDocument(orderId, { status: 'ERROR', requestPayloadJson: { sent: true } });
      const emit = blockEmit();
      patch(DadosJahService, 'consult', (async () => {
        throw new ExternalServiceError('DadosJah.consult HTTP 401', {
          provider: { provider: 'DadosJah', operation: 'consult', status: 401 },
        });
      }) as typeof DadosJahService.consult);

      await expect(FiscalService.emitForOrder(orderId)).rejects.toBeInstanceOf(ExternalServiceError);

      expect(emit.count()).toBe(0);
      expect(await documents(orderId)).toHaveLength(1);
    });

    it('re-emission is refused when the provider returns an empty list for an old reference that reached the emit call', async () => {
      const orderId = await seedFiscalOrder();
      await seedDocument(orderId, { status: 'ERROR', requestPayloadJson: { sent: true } });
      const emit = blockEmit();
      patch(DadosJahService, 'consult', (async () => ({ NFe: [] })) as unknown as typeof DadosJahService.consult);

      await expect(FiscalService.emitForOrder(orderId)).rejects.toBeInstanceOf(ConflictError);

      expect(emit.count()).toBe(0);
    });

    it('re-emission after AUTHORIZATION_ERROR also asks first: authorized there means settle it and refuse', async () => {
      const orderId = await seedFiscalOrder();
      const oldId = await seedDocument(orderId, { status: 'AUTHORIZATION_ERROR' });
      const emit = blockEmit();
      // MOCK_DADOSJAH's consult reports every reference as authorized.

      await expect(FiscalService.emitForOrder(orderId)).rejects.toBeInstanceOf(ConflictError);

      expect(emit.count()).toBe(0);
      const docs = await documents(orderId);
      expect(docs).toHaveLength(1);
      expect(docs[0]?.id).toBe(oldId);
      expect(docs[0]?.status).toBe('AUTHORIZED');
    });

    it('settling the old reference as authorized resolves its open "NF-e não emitida" tasks', async () => {
      const orderId = await seedFiscalOrder();
      const oldId = await seedDocument(orderId, { status: 'ERROR' });
      const taskId = crypto.randomUUID();
      await db.orm.public.AdminTask.create({
        id: taskId,
        type: 'NFE_EMISSION_FAILED',
        status: 'OPEN',
        orderId,
        fiscalDocumentId: oldId,
        title: 'NF-e não pôde ser emitida',
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      blockEmit();

      await expect(FiscalService.emitForOrder(orderId)).rejects.toBeInstanceOf(ConflictError);

      const [task] = await db.orm.public.AdminTask.where({ id: taskId }).all();
      expect(task?.status).toBe('RESOLVED');
    });

    it('a consult answer without a SEFAZ status keeps the document PROCESSING inside the threshold', async () => {
      const orderId = await seedFiscalOrder();
      const recent = new Date(Date.now() - 2 * 60_000);
      await seedDocument(orderId, { status: 'PROCESSING', emissionRequestedAt: recent, createdAt: recent });
      patch(DadosJahService, 'consult', (async () => ({
        NFe: [{ idExternal: `pedido-${orderId}` }],
      })) as unknown as typeof DadosJahService.consult);

      expect(await FiscalService.reconcile(`pedido-${orderId}`)).toBe('pending');
      const [doc] = await documents(orderId);
      expect(doc?.status).toBe('PROCESSING');
    });

    it('cStat 150 (authorized past the deadline) settles the document AUTHORIZED', async () => {
      const orderId = await seedFiscalOrder();
      const recent = new Date(Date.now() - 2 * 60_000);
      await seedDocument(orderId, { status: 'PROCESSING', emissionRequestedAt: recent, createdAt: recent });
      patch(DadosJahService, 'consult', (async () => ({
        NFe: [{ ...authorizedNfe(`pedido-${orderId}`), cStat: '150', xMotivo: 'Autorizado o uso da NF-e, autorização fora de prazo' }],
      })) as unknown as typeof DadosJahService.consult);
      patch(FiscalService, 'notifyBuyerIfAuthorized', (async () => true) as typeof FiscalService.notifyBuyerIfAuthorized);

      expect(await FiscalService.reconcile(`pedido-${orderId}`)).toBe('authorized');
      const [doc] = await documents(orderId);
      expect(doc?.status).toBe('AUTHORIZED');
    });

    it('a failed provider login ends the attempt in ERROR: nothing was sent', async () => {
      const orderId = await seedFiscalOrder();
      patch(DadosJahService, 'emit', (async () => {
        throw new ExternalServiceError('Falha ao autenticar na Dados Jah.', {
          provider: { provider: 'DadosJah', operation: 'login' },
        });
      }) as typeof DadosJahService.emit);

      await expect(FiscalService.emitForOrder(orderId)).rejects.toBeInstanceOf(ExternalServiceError);

      const [doc] = await documents(orderId);
      expect(doc?.status).toBe('ERROR');
    });

    it('a failure while preparing the NF-e stores plain pt-BR, not the raw error', async () => {
      const orderId = await seedFiscalOrder();
      patch(FiscalService, 'buildNfePayload', (async () => {
        throw new Error('Connection terminated unexpectedly at pg-pool');
      }) as typeof FiscalService.buildNfePayload);

      await expect(FiscalService.emitForOrder(orderId)).rejects.toThrow('Connection terminated');

      const [doc] = await documents(orderId);
      expect(doc?.status).toBe('ERROR');
      expect(doc?.sefazMessage).toBe('Não foi possível preparar a NF-e. Tente novamente em alguns minutos.');
    });

    it('a data problem found while preparing the NF-e is shown as it is', async () => {
      const orderId = await seedFiscalOrder();
      patch(FiscalService, 'buildNfePayload', (async () => {
        throw new ValidationError('Produto sem NCM cadastrado.');
      }) as typeof FiscalService.buildNfePayload);

      await expect(FiscalService.emitForOrder(orderId)).rejects.toBeInstanceOf(ValidationError);

      const [doc] = await documents(orderId);
      expect(doc?.sefazMessage).toBe('Produto sem NCM cadastrado.');
    });
  });
});
