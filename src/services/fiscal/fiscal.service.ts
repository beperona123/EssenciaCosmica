import crypto from 'crypto';
import { db } from '@/prisma/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { getTier, isSandboxTier } from '@/lib/env';
import { PAID_ORDER_STATUSES, type OrderStatus } from '@/lib/constants/order-status';
import { checkManualNfe, parseAuthorizedNfe, type ManualNfe } from './nfeXml';
import { danfeMentionsChave, isPdf } from './danfePdf';
import { get as getStoreConfig, assertConfigured } from '@/services/config/store-config.service';
import { DadosJahService, SEFAZ_AUTHORIZED_CSTAT } from './dados-jah.service';
import { S3Service } from '@/services/storage/s3.service';
import { logError } from '@/lib/log';

const CANCEL_WINDOW_MS = 24 * 60 * 60 * 1000;
const JUSTIFICATIVA_MIN_LENGTH = 15;
const JUSTIFICATIVA_MAX_LENGTH = 255;

/** IBGE UF codes — used as `cUF` on the cancellation event payload. */
const UF_CODES: Record<string, number> = {
  AC: 12, AL: 27, AP: 16, AM: 13, BA: 29, CE: 23, DF: 53, ES: 32, GO: 52,
  MA: 21, MT: 51, MS: 50, MG: 31, PA: 15, PB: 25, PR: 41, PE: 26, PI: 22,
  RJ: 33, RN: 24, RS: 43, RO: 11, RR: 14, SC: 42, SP: 35, SE: 28, TO: 17,
};

export interface FiscalDocumentRecord {
  id: string;
  orderId: string;
  ref: string;
  status: string;
  chave: string | null;
  numero: string | null;
  serie: string | null;
  protocolo: string | null;
  supersededById: string | null;
  authorizedAt: string | Date | null;
  createdAt: string | Date;
  [key: string]: unknown;
}

/** Deep-clones a value into a plain-object shape for a `Json` column. */
function toJson(value: unknown) {
  return value == null ? null : JSON.parse(JSON.stringify(value));
}

/** SEFAZ `tpAmb`: production (`1`) only in the production tier, homologação (`2`) everywhere else (`environment-tiers` D3). */
function nfeTpAmb(): '1' | '2' {
  return isSandboxTier() ? '2' : '1';
}

/** Round a monetary value to two decimal places. */
function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function money(n: number): string {
  return round2(n).toFixed(2);
}

/** `chDfe`/`nProt` present and `cStat` is the SEFAZ "authorized" code. */
function isAuthorized(nfe: { cStat?: string | null; chDfe?: string | null }): boolean {
  return nfe.cStat === SEFAZ_AUTHORIZED_CSTAT && !!nfe.chDfe;
}

/** The newest non-superseded, non-`CANCELLED` document for an order — see design D2. */
function pickActive(docs: readonly FiscalDocumentRecord[]): FiscalDocumentRecord | null {
  const candidates = docs.filter((d) => !d.supersededById && d.status !== 'CANCELLED');
  if (candidates.length === 0) return null;
  return candidates.reduce((latest, d) =>
    new Date(d.createdAt).getTime() > new Date(latest.createdAt).getTime() ? d : latest,
  );
}

/**
 * ICMS block for an item — Simples Nacional (regime 1/2) uses CSOSN, Regime
 * Normal (3) uses CST. **Open question (design.md):** the exact CSOSN field
 * shape wasn't confirmed against a real Dados Jah sandbox response at
 * implementation time — this uses the standard SEFAZ layout convention
 * (CSOSN 102, no ICMS credit) pending that confirmation.
 */
function buildIcms(regimeTributario: number, originCode: number): Record<string, unknown> {
  if (regimeTributario === 1 || regimeTributario === 2) {
    return { orig: originCode, CSOSN: '102' };
  }
  return { orig: originCode, CST: '00', modBC: 0, vBC: '0.00', pICMS: '0.00', vICMS: '0.00' };
}

/** `AdminTask` write shared by every fiscal failure path that needs operator attention. */
async function raiseAdminTask(input: {
  orderId?: string;
  fiscalDocumentId?: string;
  title: string;
  detail?: string;
}): Promise<void> {
  await db.orm.public.AdminTask.create({
    id: crypto.randomUUID(),
    type: 'NFE_EMISSION_FAILED',
    status: 'OPEN',
    orderId: input.orderId ?? null,
    fiscalDocumentId: input.fiscalDocumentId ?? null,
    title: input.title,
    detail: input.detail ?? null,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
}

/**
 * Domain layer for NF-e emission via Dados Jah — see design D3. Resolution
 * (`reconcile`) is polling-only: this provider has no callback, so the cron
 * sweep and a lazy-on-read hook are the only two callers.
 */
export class FiscalService {
  /**
   * Assembles the Dados Jah `infNF` body from the order, its items' fiscal
   * classification, its shipping-address snapshot, and the store's emitter
   * config. A product missing `ncm`/`cfop`/`originCode` raises a typed
   * "produto sem classificação fiscal" error.
   */
  static async buildNfePayload(orderId: string): Promise<Record<string, unknown>> {
    const order = await db.orm.public.Order.where({ id: orderId })
      .include('orderItems', (items) => items.include('product'))
      .include('shippingAddress')
      .include('shippingQuote')
      .first();
    if (!order) throw new NotFoundError('Pedido não encontrado.');

    const address = order.shippingAddress as Record<string, unknown> | null | undefined;
    if (!address) throw new ValidationError('Pedido sem endereço de entrega.');

    const config = await getStoreConfig();
    const sameUf = String(config.uf ?? '').toUpperCase() === String(address.state ?? '').toUpperCase();

    const items = (order.orderItems ?? []) as Array<Record<string, unknown>>;
    const det = items.map((item, index) => {
      const product = item.product as Record<string, unknown> | null | undefined;
      const ncm = product?.ncm as string | null | undefined;
      const cfop = product?.cfop as string | null | undefined;
      const originCode = product?.originCode as number | null | undefined;
      if (!ncm || !cfop || originCode === null || originCode === undefined) {
        throw new ValidationError('produto sem classificação fiscal');
      }
      const unidadeComercial = (product?.unidadeComercial as string | null | undefined) ?? 'UN';
      const quantity = Number(item.quantity);
      const unitPrice = Number(item.price);
      const grossValue = round2(quantity * unitPrice);
      const finalCfop = sameUf ? cfop : `6${cfop.slice(1)}`;

      return {
        nItem: index + 1,
        prod: {
          cProd: product?.id,
          xProd: product?.name,
          NCM: ncm,
          CFOP: finalCfop,
          uCom: unidadeComercial,
          qCom: quantity,
          vUnCom: unitPrice.toFixed(2),
          vProd: grossValue.toFixed(2),
        },
        imposto: {
          vTotTrib: '0.00',
          ICMS: buildIcms(Number(config.regimeTributario), originCode),
        },
      };
    });

    const shippingQuote = order.shippingQuote as Record<string, unknown> | null | undefined;
    const vFrete = shippingQuote ? Number(shippingQuote.price) : 0;
    const vProdTotal = det.reduce((sum, d) => sum + Number(d.prod.vProd), 0);
    const vSeg = round2(Number(order.subtotal) - Number(order.discount));

    return {
      versao: '4.00',
      ide: {
        tpAmb: nfeTpAmb(),
        serie: config.nfeSerie,
        natOp: 'Venda',
        indFinal: 1,
      },
      emit: {
        CNPJ: config.cnpj,
        xNome: config.razaoSocial,
        xFant: config.nomeFantasia,
        IE: config.inscricaoEstadual,
        CRT: config.regimeTributario,
        enderEmit: {
          xLgr: config.logradouro,
          nro: config.numero,
          xCpl: config.complemento,
          xBairro: config.bairro,
          xMun: config.municipio,
          cMun: config.municipioIbge,
          CEP: config.cep,
          UF: config.uf,
        },
      },
      dest: {
        xNome: address.recipientName,
        CPF: address.recipientCpf,
        enderDest: {
          xLgr: address.street,
          nro: address.number,
          xCpl: address.complement,
          xBairro: address.district,
          xMun: address.city,
          CEP: address.cep,
          UF: address.state,
        },
      },
      det,
      total: {
        ICMSTot: {
          vBC: '0.00',
          vICMS: '0.00',
          vProd: money(vProdTotal),
          vFrete: money(vFrete),
          vSeg: money(vSeg),
          vDesc: money(Number(order.discount)),
          vNF: money(Number(order.total)),
        },
      },
      transp: { modFrete: shippingQuote ? 0 : 9 },
      pag: { detPag: [{ tPag: '99', xPag: 'Outros', vPag: money(Number(order.total)) }] },
    };
  }

  /**
   * Idempotent emission: no-op while an active document is still
   * `PENDING`/`PROCESSING`; refuses (`ConflictError`) when one is already
   * `AUTHORIZED`; otherwise emits fresh, superseding any prior error
   * document. The same guard serves both the emit on entry to `SEPARATING` and
   * the admin "Reemitir" action.
   */
  static async emitForOrder(orderId: string): Promise<FiscalDocumentRecord | null> {
    await assertConfigured();

    const docs = (await db.orm.public.FiscalDocument.where({ orderId }).all()) as FiscalDocumentRecord[];
    const active = pickActive(docs);

    if (active?.status === 'AUTHORIZED') {
      throw new ConflictError('NF-e já autorizada para este pedido.');
    }
    if (active && (active.status === 'PENDING' || active.status === 'PROCESSING')) {
      return null;
    }

    const ref = docs.length === 0 ? `pedido-${orderId}` : `pedido-${orderId}-r${docs.length}`;

    const payload = await this.buildNfePayload(orderId);

    const fiscalDocument = (await db.orm.public.FiscalDocument.create({
      id: crypto.randomUUID(),
      orderId,
      ref,
      status: 'PROCESSING',
      requestPayloadJson: toJson(payload),
      emissionRequestedAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    })) as FiscalDocumentRecord;

    if (active) {
      await db.orm.public.FiscalDocument.where({ id: active.id }).update({
        supersededById: fiscalDocument.id,
        updatedAt: new Date(),
      });
    }

    try {
      const result = await DadosJahService.emit({ async: true, NFe: [{ idExternal: ref, infNF: payload }] });
      await db.orm.public.FiscalDocument.where({ id: fiscalDocument.id }).update({
        lastResponseJson: toJson(result),
        updatedAt: new Date(),
      });
    } catch (err) {
      await db.orm.public.FiscalDocument.where({ id: fiscalDocument.id }).update({
        status: 'ERROR',
        sefazMessage: err instanceof Error ? err.message : 'Falha ao emitir NF-e.',
        updatedAt: new Date(),
      });
      throw err;
    }

    return fiscalDocument;
  }

  /**
   * Polls the provider and resolves a `PENDING`/`PROCESSING` document — the
   * only two callers are the cron sweep and the admin-read lazy hook, since
   * this provider offers no callback. A no-op once the document is terminal.
   */
  static async reconcile(ref: string): Promise<void> {
    const doc = (await db.orm.public.FiscalDocument.first({ ref })) as FiscalDocumentRecord | null;
    if (!doc) return;
    // An NF-e issued outside the system is never reconciled with the provider (manual-fulfilment D3).
    if (doc.source === 'MANUAL') return;
    if (doc.status !== 'PENDING' && doc.status !== 'PROCESSING') return;

    const result = await DadosJahService.consult({ idExternal: ref });
    const nfe = result.NFe?.[0];
    if (!nfe) return;

    if (isAuthorized(nfe)) {
      await db.orm.public.FiscalDocument.where({ id: doc.id }).update({
        status: 'AUTHORIZED',
        chave: nfe.chDfe,
        numero: nfe.nNF ?? null,
        serie: nfe.serie ?? null,
        protocolo: nfe.nProt ?? null,
        sefazStatusCode: nfe.cStat ?? null,
        sefazMessage: nfe.xMotivo ?? null,
        authorizedAt: new Date(),
        lastResponseJson: toJson(nfe),
        updatedAt: new Date(),
      });
      await this.storeFiles(ref);
      return;
    }

    await db.orm.public.FiscalDocument.where({ id: doc.id }).update({
      status: 'AUTHORIZATION_ERROR',
      sefazStatusCode: nfe.cStat ?? null,
      sefazMessage: nfe.xMotivo ?? null,
      lastResponseJson: toJson(nfe),
      updatedAt: new Date(),
    });
    await raiseAdminTask({
      orderId: doc.orderId,
      fiscalDocumentId: doc.id,
      title: 'NF-e rejeitada pela SEFAZ',
      detail: nfe.xMotivo ?? undefined,
    });
  }

  /**
   * Best-effort: fetches the authorized XML/DANFE and uploads both to S3,
   * persisting the object keys. A failure raises an `AdminTask` but never
   * un-authorizes the document — the Dados Jah URLs still work as a
   * fallback (see the admin route's signed-URL-or-provider-URL mapping).
   */
  static async storeFiles(ref: string): Promise<void> {
    const doc = (await db.orm.public.FiscalDocument.first({ ref })) as FiscalDocumentRecord | null;
    if (!doc || !doc.chave) return;

    try {
      const result = await DadosJahService.consult({ idExternal: ref });
      const nfe = result.NFe?.[0];
      if (!nfe) return;

      const xmlKey = `nfe/${doc.chave}.xml`;
      const danfeKey = `nfe/${doc.chave}.pdf`;
      const patch: Record<string, unknown> = { updatedAt: new Date() };

      if (nfe.xml) {
        await S3Service.putObject(xmlKey, Buffer.from(nfe.xml, 'base64'), 'application/xml');
        patch.xmlS3Key = xmlKey;
      }
      if (nfe.pdf) {
        await S3Service.putObject(danfeKey, Buffer.from(nfe.pdf, 'base64'), 'application/pdf');
        patch.danfeS3Key = danfeKey;
      }
      if (nfe.xmlLink) patch.xmlUrl = nfe.xmlLink;

      await db.orm.public.FiscalDocument.where({ id: doc.id }).update(patch);
    } catch (err) {
      await raiseAdminTask({
        orderId: doc.orderId,
        fiscalDocumentId: doc.id,
        title: 'Falha ao armazenar XML/DANFE da NF-e',
        detail: err instanceof Error ? err.message : 'Falha ao enviar arquivos para o S3.',
      });
    }
  }

  /**
   * Cancels the active `AUTHORIZED` document — guarded by the order not
   * being posted yet and the ~24h SEFAZ cancellation window from
   * `authorizedAt`.
   */
  static async cancelForOrder(orderId: string, justificativa: string): Promise<FiscalDocumentRecord> {
    if (justificativa.length < JUSTIFICATIVA_MIN_LENGTH || justificativa.length > JUSTIFICATIVA_MAX_LENGTH) {
      throw new ValidationError(
        `Justificativa deve ter entre ${JUSTIFICATIVA_MIN_LENGTH} e ${JUSTIFICATIVA_MAX_LENGTH} caracteres.`,
      );
    }

    const order = await db.orm.public.Order.where({ id: orderId }).first();
    if (!order) throw new NotFoundError('Pedido não encontrado.');
    if (order.postedAt) throw new ConflictError('Pedido já postado; a NF-e não pode mais ser cancelada.');

    const docs = (await db.orm.public.FiscalDocument.where({ orderId }).all()) as FiscalDocumentRecord[];
    const active = pickActive(docs);
    if (!active || active.status !== 'AUTHORIZED' || !active.chave) {
      throw new ConflictError('Não há NF-e autorizada para cancelar.');
    }
    if (active.source === 'MANUAL') {
      throw new ConflictError('Esta NF-e foi emitida fora do sistema: cancele-a no emissor que você usou.');
    }
    if (!active.authorizedAt || Date.now() - new Date(active.authorizedAt).getTime() > CANCEL_WINDOW_MS) {
      throw new ConflictError('Prazo para cancelamento da NF-e expirado.');
    }

    const config = await getStoreConfig();
    const tpAmb = nfeTpAmb();
    const result = await DadosJahService.cancel({
      async: false,
      tpAmb,
      events: [
        {
          cUF: UF_CODES[String(config.uf ?? '').toUpperCase()] ?? null,
          chDfe: active.chave,
          dhEvento: new Date().toISOString(),
          nProt: active.protocolo,
          xJust: justificativa,
        },
      ],
    });

    return (await db.orm.public.FiscalDocument.where({ id: active.id }).update({
      status: 'CANCELLED',
      cancelJustificativa: justificativa,
      cancelledAt: new Date(),
      xmlCancelamentoUrl: (result as { xmlLink?: string })?.xmlLink ?? null,
      lastResponseJson: toJson(result),
      updatedAt: new Date(),
    })) as FiscalDocumentRecord;
  }

  /**
   * Reads and checks an NF-e issued outside the system against its order
   * (`manual-fulfilment` D2): the XML must parse as an authorized modelo-55
   * nfeProc and match the store CNPJ, the buyer's CPF, the order total and the
   * tier's environment; the DANFE must be a PDF. Whether the PDF prints the
   * chave is reported, never enforced.
   */
  private static async readManualNfe(
    order: Record<string, unknown>,
    input: { xml: Buffer; danfePdf: Buffer },
  ): Promise<{ nfe: ManualNfe; danfeChaveFound: boolean }> {
    const parsed = parseAuthorizedNfe(input.xml.toString('utf8'));
    if (!parsed.ok) throw parsed.error;
    if (!isPdf(input.danfePdf)) throw new ValidationError('O DANFE enviado não é um PDF válido.');

    const config = await getStoreConfig();
    if (!config.cnpj) throw new ValidationError('Configure o CNPJ da loja antes de anexar uma NF-e.');
    const address = order.shippingAddress as { recipientCpf?: string | null } | null | undefined;
    if (!address?.recipientCpf) throw new ValidationError('O pedido não tem o CPF do destinatário para conferir a NF-e.');

    const checked = checkManualNfe(parsed.value, {
      storeCnpj: config.cnpj,
      recipientCpf: address.recipientCpf,
      orderTotal: Number(order.total),
      isProductionTier: getTier() === 'production',
    });
    if (!checked.ok) throw checked.error;
    return { nfe: checked.value, danfeChaveFound: danfeMentionsChave(input.danfePdf, checked.value.chave) };
  }

  /** Stores a manual NF-e's XML and DANFE under the usual `nfe/<chave>.*` keys (overwriting on a replacement). */
  private static async storeManualFiles(
    chave: string,
    input: { xml: Buffer; danfePdf: Buffer },
  ): Promise<{ xmlS3Key: string; danfeS3Key: string }> {
    const xmlS3Key = `nfe/${chave}.xml`;
    const danfeS3Key = `nfe/${chave}.pdf`;
    await S3Service.putObject(xmlS3Key, input.xml, 'application/xml');
    await S3Service.putObject(danfeS3Key, input.danfePdf, 'application/pdf');
    return { xmlS3Key, danfeS3Key };
  }

  /** The fields a manual NF-e writes on its `FiscalDocument`. */
  private static manualDocumentFields(nfe: ManualNfe, keys: { xmlS3Key: string; danfeS3Key: string }) {
    const authorizedAt = nfe.authorizedAt && !Number.isNaN(Date.parse(nfe.authorizedAt)) ? new Date(nfe.authorizedAt) : new Date();
    return {
      chave: nfe.chave,
      numero: nfe.numero,
      serie: nfe.serie,
      protocolo: nfe.protocolo,
      sefazStatusCode: SEFAZ_AUTHORIZED_CSTAT,
      xmlS3Key: keys.xmlS3Key,
      danfeS3Key: keys.danfeS3Key,
      authorizedAt,
      updatedAt: new Date(),
    };
  }

  /**
   * Refuses a chave any document already records, manual or from Dados Jah:
   * one NF-e belongs to one order, and its files live under the shared
   * `nfe/<chave>.*` keys, which an attach would otherwise overwrite.
   */
  private static async assertChaveUnused(chave: string): Promise<void> {
    if (await db.orm.public.FiscalDocument.first({ chave })) {
      throw new ConflictError('Esta NF-e já está registrada em um pedido.');
    }
  }

  /**
   * Attaches an NF-e issued outside the system (`manual-fulfilment` D2/D3):
   * its XML and DANFE go to S3, and the document is recorded `AUTHORIZED`
   * with source `MANUAL`, superseding an error document. Refused while a
   * provider emission is still `PENDING`/`PROCESSING`: that one could still be
   * authorized, leaving two NF-e for one order.
   */
  static async attachManualNfe(
    orderId: string,
    input: { xml: Buffer; danfePdf: Buffer },
  ): Promise<{ fiscalDocument: FiscalDocumentRecord; danfeChaveFound: boolean }> {
    const order = await db.orm.public.Order.where({ id: orderId }).include('shippingAddress').first();
    if (!order) throw new NotFoundError('Pedido não encontrado.');
    if (!PAID_ORDER_STATUSES.includes(order.status as OrderStatus)) {
      throw new ConflictError('O pedido ainda não foi pago: anexe a NF-e depois da aprovação do pagamento.');
    }

    const docs = (await db.orm.public.FiscalDocument.where({ orderId }).all()) as FiscalDocumentRecord[];
    const active = pickActive(docs);
    if (active?.status === 'AUTHORIZED') throw new ConflictError('Este pedido já tem uma NF-e autorizada.');
    if (active && (active.status === 'PENDING' || active.status === 'PROCESSING')) {
      throw new ConflictError(
        'Há uma emissão de NF-e em andamento na Dados Jah para este pedido. Aguarde o resultado antes de anexar uma NF-e emitida por fora.',
      );
    }

    const { nfe, danfeChaveFound } = await this.readManualNfe(order as Record<string, unknown>, input);
    await this.assertChaveUnused(nfe.chave);
    const keys = await this.storeManualFiles(nfe.chave, input);

    const fiscalDocument = (await db.orm.public.FiscalDocument.create({
      id: crypto.randomUUID(),
      orderId,
      ref: `manual-${nfe.chave}`,
      status: 'AUTHORIZED',
      source: 'MANUAL',
      ...this.manualDocumentFields(nfe, keys),
      createdAt: new Date(),
    })) as FiscalDocumentRecord;

    if (active) {
      await db.orm.public.FiscalDocument.where({ id: active.id }).update({
        supersededById: fiscalDocument.id,
        updatedAt: new Date(),
      });
    }
    return { fiscalDocument, danfeChaveFound };
  }

  /**
   * "Substituir NF-e" (`manual-fulfilment` D3b): re-uploads a wrong manual
   * NF-e before dispatch, under the same checks. With the same chave, the files
   * are replaced in place. With another chave, a new `MANUAL` document
   * supersedes the old one, and `previousChave` tells the admin which NF-e to
   * cancel in the emitter. Refused for a provider document, and once a label
   * exists or the order is `SHIPPED`/`DELIVERED`: the chave is already on it.
   */
  static async replaceManualNfe(
    orderId: string,
    input: { xml: Buffer; danfePdf: Buffer },
  ): Promise<{ fiscalDocument: FiscalDocumentRecord; danfeChaveFound: boolean; previousChave: string | null }> {
    const order = await db.orm.public.Order.where({ id: orderId }).include('shippingAddress').first();
    if (!order) throw new NotFoundError('Pedido não encontrado.');
    if (order.status !== 'PAYMENT_APPROVED' && order.status !== 'SEPARATING') {
      throw new ConflictError('Só a NF-e de um pedido pago e ainda não despachado pode ser substituída.');
    }

    const shipment = await db.orm.public.Shipment.where({ orderId, type: 'ORIGINAL' }).first();
    const hasLabel = Boolean(shipment && !['DRAFT', 'QUOTE_LOCKED', 'CANCELLED'].includes(shipment.status));
    if (hasLabel) {
      throw new ConflictError('O pedido já foi despachado: a NF-e está na etiqueta e não pode mais ser substituída.');
    }

    const docs = (await db.orm.public.FiscalDocument.where({ orderId }).all()) as FiscalDocumentRecord[];
    const active = pickActive(docs);
    if (!active || active.status !== 'AUTHORIZED' || active.source !== 'MANUAL' || !active.chave) {
      throw new ConflictError('Só uma NF-e emitida por fora e já anexada pode ser substituída.');
    }

    const { nfe, danfeChaveFound } = await this.readManualNfe(order as Record<string, unknown>, input);

    if (nfe.chave === active.chave) {
      const keys = await this.storeManualFiles(nfe.chave, input);
      await db.orm.public.FiscalDocument.where({ id: active.id }).update(this.manualDocumentFields(nfe, keys));
      const fiscalDocument = (await db.orm.public.FiscalDocument.where({ id: active.id }).first()) as FiscalDocumentRecord;
      return { fiscalDocument, danfeChaveFound, previousChave: null };
    }

    await this.assertChaveUnused(nfe.chave);
    const keys = await this.storeManualFiles(nfe.chave, input);
    const fiscalDocument = (await db.orm.public.FiscalDocument.create({
      id: crypto.randomUUID(),
      orderId,
      ref: `manual-${nfe.chave}`,
      status: 'AUTHORIZED',
      source: 'MANUAL',
      ...this.manualDocumentFields(nfe, keys),
      createdAt: new Date(),
    })) as FiscalDocumentRecord;
    await db.orm.public.FiscalDocument.where({ id: active.id }).update({
      supersededById: fiscalDocument.id,
      updatedAt: new Date(),
    });
    return { fiscalDocument, danfeChaveFound, previousChave: active.chave };
  }

  /** The order's active (newest non-superseded, non-`CANCELLED`) `FiscalDocument`, or `null`. */
  static async getActiveDocument(orderId: string): Promise<FiscalDocumentRecord | null> {
    const docs = (await db.orm.public.FiscalDocument.where({ orderId }).all()) as FiscalDocumentRecord[];
    return pickActive(docs);
  }

  /**
   * DANFE URL of the order's active `AUTHORIZED` document — a signed S3 URL,
   * falling back to the stored provider URL — or `null` when there is none.
   */
  static async authorizedDanfeUrl(orderId: string): Promise<string | null> {
    const active = await this.getActiveDocument(orderId);
    if (active?.status !== 'AUTHORIZED') return null;
    const fallback = (active.danfeUrl as string | null | undefined) ?? null;
    const key = active.danfeS3Key as string | null | undefined;
    if (!key) return fallback;
    try {
      return await S3Service.getSignedUrl(key);
    } catch (err) {
      logError('fiscal.service', `DANFE signing failed for order ${orderId}; using the provider URL`, err);
      return fallback;
    }
  }

  /** The active `AUTHORIZED` document's chave — required for dispatch. */
  static async chaveForOrder(orderId: string): Promise<string> {
    const docs = (await db.orm.public.FiscalDocument.where({ orderId }).all()) as FiscalDocumentRecord[];
    const active = pickActive(docs);
    if (!active || active.status !== 'AUTHORIZED' || !active.chave) {
      throw new NotFoundError('NF-e autorizada não encontrada para este pedido.');
    }
    return active.chave;
  }
}

export { raiseAdminTask };
