import crypto from 'crypto';
import { db } from '@/prisma/db';
import { ConflictError, ExternalServiceError, InfrastructureError, NotFoundError, ValidationError } from '@/lib/errors';
import { logError } from '@/lib/log';
import { isUniqueViolation } from '@/lib/isUniqueViolation';
import { getTier, isSandboxTier } from '@/lib/env';
import { isNfeStuck } from './nfe-stuck';
import { pickActiveFiscalDocument } from './pending-nfe';
import type { NfeStatus } from '@/lib/constants/nfe-status';
import { canEmitNfe } from '@/services/orders/unlaunchedItem';
import { checkManualNfe, parseAuthorizedNfe, type ManualNfe } from './nfeXml';
import { danfeMentionsChave, isPdf } from './danfePdf';
import { get as getStoreConfig, assertConfigured } from '@/services/config/store-config.service';
import { resolveIbgeFromCep } from '@/services/address/resolveIbge';
import { DadosJahService, SEFAZ_AUTHORIZED_CSTAT, type DadosJahNfeConsultResult } from './dados-jah.service';
import { SEFAZ_AUTHORIZED_CSTATS } from './sefazStatus';
import { S3Service } from '@/services/storage/s3.service';
import { AdminTaskService } from '@/services/admin/admin-task.service';
import { sendNfeAuthorizedEmail } from '@/services/notifications/order-notification.service';
import {
  FISCAL_KEY_VERSION_METADATA,
  decryptFiscalDoc,
  encryptFiscalDoc,
} from './fiscalCrypto';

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

const BRT_OFFSET_MS = 3 * 60 * 60 * 1000;

/** Formats an NF-e `ide.dhEmi` timestamp in fixed UTC-3 (`YYYY-MM-DDTHH:mm:ss-03:00`). */
function formatNfeDhEmi(date: Date = new Date()): string {
  const brt = new Date(date.getTime() - BRT_OFFSET_MS);
  return `${brt.toISOString().slice(0, 19)}-03:00`;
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

function toCents(n: number): number {
  return Math.max(0, Math.round(n * 100));
}

function centsToMoney(cents: number): string {
  return (cents / 100).toFixed(2);
}

/**
 * Distributes `totalCents` proportionally across items by gross cents with
 * remainder cents placed on the last item so line sums equal `ICMSTot` to the cent
 * (SEFAZ W08-10 / W10-10).
 */
function prorateCents(totalCents: number, itemGrossCents: readonly number[], capToGross = false): number[] {
  if (itemGrossCents.length === 0) return [];
  const grossSum = itemGrossCents.reduce((sum, g) => sum + Math.max(0, g), 0);
  const target = capToGross
    ? Math.min(Math.max(0, Math.round(totalCents)), grossSum)
    : Math.max(0, Math.round(totalCents));
  if (target === 0 || grossSum === 0) return itemGrossCents.map(() => 0);

  const allocations = itemGrossCents.map((g, i) => {
    if (i === itemGrossCents.length - 1) return 0;
    const share = Math.floor((target * Math.max(0, g)) / grossSum);
    return capToGross ? Math.min(share, Math.max(0, g)) : share;
  });
  let remainder = target - allocations.reduce((sum, a) => sum + a, 0);
  const lastIdx = itemGrossCents.length - 1;
  const lastGross = Math.max(0, itemGrossCents[lastIdx]);
  if (!capToGross || remainder <= lastGross) {
    allocations[lastIdx] = remainder;
    return allocations;
  }
  allocations[lastIdx] = lastGross;
  remainder -= lastGross;
  for (let i = lastIdx - 1; i >= 0 && remainder > 0; i--) {
    const room = Math.max(0, itemGrossCents[i]) - allocations[i];
    const extra = Math.min(room, remainder);
    allocations[i] += extra;
    remainder -= extra;
  }
  return allocations;
}

/** `chDfe` present and `cStat` is a SEFAZ "authorized" code (100, or 150 when authorized past the deadline). */
function isAuthorized(nfe: { cStat?: string | null; chDfe?: string | null }): boolean {
  return !!nfe.cStat && SEFAZ_AUTHORIZED_CSTATS.includes(nfe.cStat) && !!nfe.chDfe;
}

/** Dados Jah returns plain UTF-8 XML in sync emit responses (`<?xml...`), while tests/mocks may pass base64. */
function decodeXmlContent(rawXml: string): Buffer {
  return rawXml.trimStart().startsWith('<')
    ? Buffer.from(rawXml, 'utf8')
    : Buffer.from(rawXml, 'base64');
}

/** The newest non-superseded, non-`CANCELLED` document for an order — see design D2. */
function pickActive(docs: readonly FiscalDocumentRecord[]): FiscalDocumentRecord | null {
  return pickActiveFiscalDocument(docs);
}

/**
 * ICMS block for an item — Simples Nacional / MEI (regime 1, 2, 4) uses CSOSN,
 * Regime Normal (3) uses CST. **Open question (design.md):** the exact CSOSN
 * field shape wasn't confirmed against a real Dados Jah sandbox response at
 * implementation time — this uses the standard SEFAZ layout convention
 * (CSOSN 102, no ICMS credit) pending that confirmation.
 */
function buildIcms(regimeTributario: number, originCode: number): Record<string, unknown> {
  if (regimeTributario === 1 || regimeTributario === 2 || regimeTributario === 4) {
    return { orig: originCode, CSOSN: '102' };
  }
  return { orig: originCode, CST: '00', modBC: 0, vBC: '0.00', pICMS: '0.00', vICMS: '0.00' };
}

/** What one `reconcile` call did to its document; the cron sweep reports counts per outcome. */
export type ReconcileOutcome = 'authorized' | 'rejected' | 'error' | 'pending' | 'noop';

const OPEN_STATUSES = ['PENDING', 'PROCESSING'];

/**
 * A provider failure the same call can never fix: any 4xx (insufficient
 * balance, invalid data, bad credentials) except 408 (timeout) and 429 (rate
 * limit), which are the provider asking us to retry. A 5xx, a timeout or a
 * network failure carries no verdict, so the document stays open.
 */
function isDefinitiveProviderFailure(err: unknown): boolean {
  if (!(err instanceof ExternalServiceError)) return false;
  const status = err.provider?.status;
  return typeof status === 'number' && status >= 400 && status < 500 && status !== 408 && status !== 429;
}

/**
 * A refusal of the emit POST itself: a definitive failure whose body is the provider's own JSON answer.
 * A 404 (the emit route always exists, so it is a gateway or routing page) or a non-JSON body (HTML, empty)
 * carries no verdict: on 2026-11-30 an HTML 404 came back while SEFAZ authorized the NF-e
 * (fix-nfe-emit-html-404-ambiguous). Those stay open for the reconcile.
 */
function isDefinitiveEmitRefusal(err: unknown): boolean {
  if (!isDefinitiveProviderFailure(err) || !(err instanceof ExternalServiceError)) return false;
  if (err.provider?.status === 404) return false;
  // The stored body is cut at MAX_PROVIDER_BODY_CHARS, so a long JSON refusal no longer parses: look at its shape.
  return /^[{[]/.test((err.provider?.body ?? '').trimStart());
}

/** The provider has no NF-e under this `ref` (yet): a 404, or Dados Jah's 400 "Nenhuma NFe encontrada". */
function isNoNfeFound(err: unknown): boolean {
  if (!(err instanceof ExternalServiceError)) return false;
  const status = err.provider?.status;
  return status === 404 || (status === 400 && (err.provider?.body ?? '').includes('Nenhuma NFe encontrada'));
}

function normalizeProviderMessage(value: unknown): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (Array.isArray(value)) {
    const parts = value
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .map((item) => item.trim());
    return parts.length > 0 ? parts.join('; ') : null;
  }
  return null;
}

/** The provider's own message from an error body (`{message}` / `{xMotivo}` / `{error}`), else the error text. */
function providerFailureMessage(err: unknown): string {
  if (err instanceof ExternalServiceError) {
    const body = err.provider?.body;
    if (body) {
      try {
        const parsed: unknown = JSON.parse(body);
        if (parsed && typeof parsed === 'object') {
          const { message, error, xMotivo } = parsed as Record<string, unknown>;
          const text = [message, xMotivo, error]
            .map(normalizeProviderMessage)
            .find((v): v is string => v !== null);
          if (text) return text;
        }
      } catch {
        // not JSON: fall through to the raw excerpt
      }
      return body.slice(0, 300);
    }
  }
  return err instanceof Error ? err.message : 'Falha ao consultar o provedor de NF-e.';
}

/** `AdminTask` write shared by every fiscal failure path that needs operator attention. */
const PREVIOUS_NFE_UNCONFIRMED =
  'A NF-e anterior ainda está em processamento na Dados Jah. Tente novamente em alguns minutos.';

/** A failed Dados Jah login: `ensureToken` runs before the request, so nothing was sent. */
function isLoginFailure(err: unknown): boolean {
  return err instanceof ExternalServiceError && err.provider?.operation === 'login';
}

/** What the admin sees when an emission failed before the provider call. */
function preparationFailureMessage(err: unknown): string {
  if (err instanceof ValidationError || err instanceof NotFoundError || err instanceof ConflictError) return err.message;
  return 'Não foi possível preparar a NF-e. Tente novamente em alguns minutos.';
}

/** Closes the open "NF-e não pôde ser emitida" tasks of a document that turned out authorized. */
async function resolveEmissionFailureTasks(fiscalDocumentId: string): Promise<void> {
  try {
    await db.orm.public.AdminTask.where({ fiscalDocumentId, type: 'NFE_EMISSION_FAILED', status: 'OPEN' }).updateAll({
      status: 'RESOLVED',
      resolvedAt: new Date(),
      updatedAt: new Date(),
    });
  } catch (err) {
    logError('fiscal.emit', `resolving stale emission-failure tasks of ${fiscalDocumentId} failed`, err);
  }
}

const FILES_MISSING_TASK_TITLE = 'Arquivos da NF-e ainda não guardados';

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
   * Atomically allocates the next positive sequential NF-e number (`ide.nNF`)
   * for `(cnpj, serie)` via PostgreSQL upsert (`ON CONFLICT DO UPDATE`).
   */
  private static async allocateNfeNumber(cnpj: string, serie: number): Promise<string> {
    const id = crypto.randomUUID();
    const plan = db.raw.sql`
      INSERT INTO "NfeSequence" ("id", "cnpj", "serie", "lastNumero", "updatedAt")
      VALUES (${id}, ${cnpj}, ${serie}, 1, NOW())
      ON CONFLICT ("cnpj", "serie")
      DO UPDATE SET "lastNumero" = "NfeSequence"."lastNumero" + 1, "updatedAt" = NOW()
      RETURNING "lastNumero"
    `
      .returnsRow({ lastNumero: 'pg/int4@1' })
      .build();
    for await (const row of db.runtime().query(plan)) {
      return String(row.lastNumero);
    }
    throw new InfrastructureError('Falha ao alocar número sequencial da NF-e.');
  }

  /**
   * Assembles the Dados Jah `infNF` body from the order, its items' fiscal
   * classification, its shipping-address snapshot, and the store's emitter
   * config. A product missing `ncm`/`cfop`/`originCode` raises a typed
   * "produto sem classificação fiscal" error.
   */
  static async buildNfePayload(
    orderId: string,
    options?: { nNF?: string; now?: Date },
  ): Promise<Record<string, unknown>> {
    const order = await db.orm.public.Order.where({ id: orderId })
      .include('orderItems', (items) => items.include('product'))
      .include('shippingAddress')
      .include('shippingQuote')
      .first();
    if (!order) throw new NotFoundError('Pedido não encontrado.');

    const address = order.shippingAddress as Record<string, unknown> | null | undefined;
    if (!address) throw new ValidationError('Pedido sem endereço de entrega.');
    const recipientCpf = String(address.recipientCpf ?? '').trim();
    if (!recipientCpf) {
      throw new ValidationError('Pedido sem CPF do destinatário para emissão da NF-e.');
    }
    const recipientCmum = await resolveIbgeFromCep(
      String(address.cep ?? ''),
      (address.ibge as string | null | undefined) ?? null,
    );
    if (!recipientCmum) {
      throw new ValidationError('Pedido sem código IBGE (cMun) do município do destinatário para emissão da NF-e.');
    }

    const config = await getStoreConfig();
    const sameUf = String(config.uf ?? '').toUpperCase() === String(address.state ?? '').toUpperCase();

    const items = (order.orderItems ?? []) as Array<Record<string, unknown>>;
    const preparedItems = items.map((item) => {
      const product = item.product as Record<string, unknown> | null | undefined;
      const ncm = product?.ncm as string | null | undefined;
      const cfop = product?.cfop as string | null | undefined;
      const originCode = product?.originCode as number | null | undefined;
      if (!ncm || !cfop || !/^\d{4}$/.test(cfop) || originCode === null || originCode === undefined) {
        throw new ValidationError('produto sem classificação fiscal');
      }
      const unidadeComercial = (product?.unidadeComercial as string | null | undefined) ?? 'UN';
      const quantity = Number(item.quantity);
      const unitPrice = Number(item.price);
      const grossValue = round2(quantity * unitPrice);
      const finalCfop = `${sameUf ? '5' : '6'}${cfop.slice(1)}`;
      return {
        product,
        ncm,
        finalCfop,
        originCode,
        unidadeComercial,
        quantity,
        unitPrice,
        grossCents: toCents(grossValue),
      };
    });

    const shippingQuote = order.shippingQuote as Record<string, unknown> | null | undefined;
    const freightCents = shippingQuote ? toCents(Number(shippingQuote.price)) : 0;
    const discountCents = toCents(Number(order.discount ?? 0));
    const itemGrossCents = preparedItems.map((i) => i.grossCents);
    const freightAlloc = prorateCents(freightCents, itemGrossCents);
    const discountAlloc = prorateCents(discountCents, itemGrossCents, true);

    const det = preparedItems.map((item, index) => ({
      nItem: index + 1,
      prod: {
        cProd: item.product?.id,
        xProd: item.product?.name,
        NCM: item.ncm,
        CFOP: item.finalCfop,
        uCom: item.unidadeComercial,
        qCom: item.quantity,
        vUnCom: item.unitPrice.toFixed(2),
        vProd: centsToMoney(item.grossCents),
        vFrete: centsToMoney(freightAlloc[index] ?? 0),
        vDesc: centsToMoney(discountAlloc[index] ?? 0),
        indTot: 1,
      },
      imposto: {
        vTotTrib: '0.00',
        ICMS: buildIcms(Number(config.regimeTributario), item.originCode),
        PIS: { CST: '99', vBC: '0.00', pPIS: '0.00', vPIS: '0.00' },
        COFINS: { CST: '99', vBC: '0.00', pCOFINS: '0.00', vCOFINS: '0.00' },
      },
    }));

    const vProdTotalCents = preparedItems.reduce((sum, item) => sum + item.grossCents, 0);

    return {
      versao: '4.00',
      ide: {
        tpAmb: nfeTpAmb(),
        mod: 55,
        serie: String(config.nfeSerie),
        nNF: options?.nNF ?? '1',
        dhEmi: formatNfeDhEmi(options?.now),
        tpNF: 1,
        idDest: sameUf ? 1 : 2,
        cMunFG: config.municipioIbge,
        finNFe: 1,
        natOp: 'Venda',
        indFinal: 1,
        indPres: 2,
        indIntermed: 0,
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
        CPF: recipientCpf,
        indIEDest: 9,
        enderDest: {
          xLgr: address.street,
          nro: address.number,
          xCpl: address.complement,
          xBairro: address.district,
          xMun: address.city,
          cMun: recipientCmum,
          CEP: address.cep,
          UF: address.state,
        },
      },
      det,
      total: {
        ICMSTot: {
          vBC: '0.00',
          vICMS: '0.00',
          vProd: centsToMoney(vProdTotalCents),
          vFrete: centsToMoney(freightCents),
          vSeg: '0.00',
          vDesc: centsToMoney(discountCents),
          vPIS: '0.00',
          vCOFINS: '0.00',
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

    // A fiscal document for a sale nobody paid is a legal liability, so the
    // check sits before any row or provider call (AD20); `attachManualNfe`
    // has the same guard.
    const order = await db.orm.public.Order.where({ id: orderId }).first();
    if (!order) throw new NotFoundError('Pedido não encontrado.');
    if (!canEmitNfe(order.status)) {
      throw new ConflictError('O pedido ainda não foi pago: emita a NF-e depois da aprovação do pagamento.');
    }

    const docs = (await db.orm.public.FiscalDocument.where({ orderId }).all()) as FiscalDocumentRecord[];
    const active = pickActive(docs);

    if (active?.status === 'AUTHORIZED') {
      throw new ConflictError('NF-e já autorizada para este pedido.');
    }
    if (active && (active.status === 'PENDING' || active.status === 'PROCESSING')) {
      return null;
    }

    // An `ERROR` or `AUTHORIZATION_ERROR` may hide an NF-e the provider authorized after all (a lost or
    // early answer): ask before issuing another.
    if (active && (active.status === 'ERROR' || active.status === 'AUTHORIZATION_ERROR') && active.source !== 'MANUAL') {
      await this.assertPreviousEmissionNotAuthorized(active);
    }

    const ref = docs.length === 0 ? `pedido-${orderId}` : `pedido-${orderId}-r${docs.length}`;

    // The row claims the reference before a number is allocated: of two simultaneous clicks, the second
    // collides on the unique `ref` and no NF-e number is burnt.
    let fiscalDocument: FiscalDocumentRecord;
    try {
      fiscalDocument = (await db.orm.public.FiscalDocument.create({
        id: crypto.randomUUID(),
        orderId,
        ref,
        status: 'PROCESSING',
        emissionRequestedAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      })) as FiscalDocumentRecord;
    } catch (err) {
      if (isUniqueViolation(err)) throw new ConflictError('A emissão da NF-e deste pedido já está em andamento.');
      throw err;
    }

    if (active) {
      await db.orm.public.FiscalDocument.where({ id: active.id }).update({
        supersededById: fiscalDocument.id,
        updatedAt: new Date(),
      });
    }

    let payload: Record<string, unknown>;
    try {
      payload = await this.buildNfePayload(orderId);
      const emitBlock = payload.emit as { CNPJ?: unknown };
      const ideBlock = payload.ide as Record<string, unknown>;
      ideBlock.nNF = await this.allocateNfeNumber(String(emitBlock.CNPJ ?? ''), Number(ideBlock.serie));
      await db.orm.public.FiscalDocument.where({ id: fiscalDocument.id }).update({
        requestPayloadJson: toJson(payload),
        updatedAt: new Date(),
      });
    } catch (err) {
      // Nothing reached the provider: the attempt ended here. Our own data errors are shown as they are;
      // anything else (database, driver) stays in the logs and the admin sees plain pt-BR.
      logError('fiscal.emit', `preparing ${ref} failed before the provider call`, err);
      await this.claimEmissionError(fiscalDocument, preparationFailureMessage(err));
      throw err;
    }

    let result: Awaited<ReturnType<typeof DadosJahService.emit>>;
    try {
      result = await DadosJahService.emit({ async: false, NFe: [{ idExternal: ref, infNF: payload }] });
    } catch (err) {
      // Definitive refusal, missing credentials, or a failed login (`ensureToken` runs before the POST):
      // the NF-e was not issued.
      if (isDefinitiveEmitRefusal(err) || err instanceof InfrastructureError || isLoginFailure(err)) {
        await this.claimEmissionError(fiscalDocument, providerFailureMessage(err));
      } else {
        // A timeout, a 5xx or an unreadable answer: SEFAZ may have authorized it. The document stays
        // open and the reconcile (cron or admin view) asks the provider by `ref`.
        logError('fiscal.emit', `emission outcome unknown for ${ref}; left PROCESSING for reconcile`, err);
        await db.orm.public.FiscalDocument.where({ id: fiscalDocument.id, status: 'PROCESSING' }).updateAll({
          lastResponseJson: toJson({
            transientFailure: {
              status: err instanceof ExternalServiceError ? (err.provider?.status ?? null) : null,
              message: err instanceof Error ? err.message : String(err),
              at: new Date().toISOString(),
            },
          }),
          updatedAt: new Date(),
        });
        // Its own code: the admin is told the NF-e is being confirmed, never to emit it again.
        if (err instanceof ExternalServiceError) {
          throw new ExternalServiceError(err.message, { code: 'NFE_EMISSION_PENDING', provider: err.provider, cause: err });
        }
      }
      throw err;
    }

    // The provider answered: from here on, a failure of ours never turns its verdict into `ERROR`. An
    // unrecorded answer leaves the document `PROCESSING`, and the reconcile reads it again by `ref`.
    try {
      await db.orm.public.FiscalDocument.where({ id: fiscalDocument.id, status: 'PROCESSING' }).updateAll({
        lastResponseJson: toJson(result),
        updatedAt: new Date(),
      });
      const inlineNfe = result.NFe?.[0];
      if (inlineNfe) await this.settleDocumentFromNfe(fiscalDocument, inlineNfe);
    } catch (err) {
      logError('fiscal.emit', `provider answered for ${ref} but recording it failed; reconcile will settle it`, err);
    }
    const current = await db.orm.public.FiscalDocument.where({ id: fiscalDocument.id }).first();
    return (current as FiscalDocumentRecord | null) ?? fiscalDocument;
  }

  /** Ends an emission attempt that never got a provider verdict worth waiting for; a claim, so a settled document is left alone. */
  private static async claimEmissionError(doc: FiscalDocumentRecord, message: string): Promise<void> {
    await db.orm.public.FiscalDocument.where({ id: doc.id, status: 'PROCESSING' }).updateAll({
      status: 'ERROR',
      sefazMessage: message,
      updatedAt: new Date(),
    });
  }

  /**
   * Before a re-emission over an `ERROR` document, asks the provider about the old `ref`. Authorized there:
   * settles the old document and refuses (one sale, one NF-e). Not found or rejected: the re-emission may
   * go on. Anything uncertain (the provider unreachable, the NF-e still being processed) refuses for now.
   */
  private static async assertPreviousEmissionNotAuthorized(previous: FiscalDocumentRecord): Promise<void> {
    let result: Awaited<ReturnType<typeof DadosJahService.consult>>;
    try {
      result = await DadosJahService.consult({ idExternal: previous.ref });
    } catch (err) {
      if (isNoNfeFound(err)) return; // 400 "Nenhuma NFe encontrada": nothing was issued under the old ref
      throw err; // any other answer is not a "no": refuse for now
    }
    const nfe = result.NFe?.[0];
    if (!nfe) {
      // An empty list is not the provider's "not found" (that is a 400): if the old attempt reached the
      // emit call, its outcome is still unknown.
      if (previous.requestPayloadJson) throw new ConflictError(PREVIOUS_NFE_UNCONFIRMED);
      return;
    }
    if (isAuthorized(nfe)) {
      await this.settleDocumentFromNfe(previous, nfe);
      await resolveEmissionFailureTasks(previous.id);
      throw new ConflictError('NF-e já autorizada para este pedido: a emissão anterior foi concluída pela SEFAZ.');
    }
    if (!nfe.cStat) throw new ConflictError(PREVIOUS_NFE_UNCONFIRMED);
  }

  /**
   * Polls the provider and resolves a `PENDING`/`PROCESSING` document — the
   * only two callers are the cron sweep and the admin-read lazy hook, since
   * this provider offers no callback. A no-op once the document is terminal
   * or superseded by a manual NF-e.
   *
   * Every write is a claim on the status read above (`updateAll`, which keeps
   * the filter in the UPDATE): of the cron sweep and the lazy hook racing on
   * one document, or a manual attach closing it, exactly one result is
   * applied, so a late provider answer never overwrites a settled NF-e and
   * the operator task is raised once.
   *
   * A definitive provider failure (see `isDefinitiveProviderFailure`) or no
   * NF-e past the stuck threshold ends in `ERROR`; a transient one keeps the
   * document open and records the attempt.
   */
  static async reconcile(ref: string): Promise<ReconcileOutcome> {
    const doc = (await db.orm.public.FiscalDocument.first({ ref })) as FiscalDocumentRecord | null;
    if (!doc) return 'noop';
    // An NF-e issued outside the system is never reconciled with the provider (manual-fulfilment D3).
    if (doc.source === 'MANUAL') return 'noop';
    if (doc.supersededById) return 'noop';
    if (!OPEN_STATUSES.includes(doc.status)) return 'noop';

    let result: Awaited<ReturnType<typeof DadosJahService.consult>>;
    try {
      result = await DadosJahService.consult({ idExternal: ref });
    } catch (err) {
      // Only a provider failure carries a verdict; anything else (our own bug,
      // a database error) is not the provider's fault and surfaces to the caller.
      if (!(err instanceof ExternalServiceError)) throw err;
      // "No NF-e for this ref" while the emission may still be in flight (a sync emit takes as long as
      // SEFAZ does) is not a verdict yet: only past the stuck threshold.
      if (isDefinitiveProviderFailure(err) && !(isNoNfeFound(err) && !isNfeStuck(doc))) {
        const rawMessage = providerFailureMessage(err);
        const detailMessage = rawMessage.includes('Nenhuma NFe encontrada')
          ? `${rawMessage} — o lote assíncrono pode ter sido rejeitado na validação do payload (DTO/XSD) antes do envio à SEFAZ.`
          : rawMessage;
        return this.failOpenDocument(doc, detailMessage, {
          status: err.provider?.status ?? null,
          message: rawMessage,
        });
      }
      // Not found inside the threshold is the expected answer while SEFAZ works: not an error to report.
      if (!isNoNfeFound(err)) logError('fiscal.reconcile', `transient provider failure for ${ref}`, err);
      await db.orm.public.FiscalDocument.where({ id: doc.id, status: doc.status as NfeStatus }).updateAll({
        lastResponseJson: toJson({
          transientFailure: { status: err.provider?.status ?? null, message: err.message, at: new Date().toISOString() },
        }),
        updatedAt: new Date(),
      });
      return 'pending';
    }

    const nfe = result.NFe?.[0];
    if (!nfe || !nfe.cStat) {
      // No NF-e, or one without a SEFAZ status yet (still being processed): only past the threshold is it a failure.
      if (isNfeStuck(doc)) {
        return this.failOpenDocument(doc, 'O provedor não retornou a NF-e dentro do prazo.', { noNfeBody: true });
      }
      return 'pending';
    }

    return this.settleDocumentFromNfe(doc, nfe);
  }

  /**
   * Claims an open `FiscalDocument` and transitions it to `AUTHORIZED` or
   * `AUTHORIZATION_ERROR` from a Dados Jah NF-e payload (used by both sync
   * `emitForOrder` and polling `reconcile`).
   */
  private static async settleDocumentFromNfe(
    doc: FiscalDocumentRecord,
    nfe: DadosJahNfeConsultResult,
  ): Promise<ReconcileOutcome> {
    // No SEFAZ status yet: neither authorized nor rejected. The document stays open for the reconcile.
    if (!nfe.cStat) return 'pending';
    if (isAuthorized(nfe)) {
      const claimed = await db.orm.public.FiscalDocument.where({ id: doc.id, status: doc.status as NfeStatus }).updateAll({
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
      if (claimed.length === 0) return 'noop';
      // The NF-e is authorized whatever happens next: files and the buyer e-mail are best-effort.
      let filesStored = false;
      try {
        filesStored = await this.storeFiles(doc.ref, { ...doc, chave: nfe.chDfe ?? doc.chave }, nfe);
      } catch (err) {
        logError('fiscal.settle', `storing the files of authorized ${doc.ref} failed`, err);
      }
      // The e-mail links to the stored files: without both, the cron stores them and sends it later.
      if (!filesStored) return 'authorized';
      try {
        await this.notifyBuyerIfAuthorized(doc.id, doc.orderId);
      } catch (err) {
        logError('fiscal.settle', `notifying the buyer of authorized ${doc.ref} failed`, err);
      }
      return 'authorized';
    }

    const rejected = await db.orm.public.FiscalDocument.where({ id: doc.id, status: doc.status as NfeStatus }).updateAll({
      status: 'AUTHORIZATION_ERROR',
      sefazStatusCode: nfe.cStat ?? null,
      sefazMessage: nfe.xMotivo ?? null,
      lastResponseJson: toJson(nfe),
      updatedAt: new Date(),
    });
    if (rejected.length === 0) return 'noop';
    await raiseAdminTask({
      orderId: doc.orderId,
      fiscalDocumentId: doc.id,
      title: 'NF-e rejeitada pela SEFAZ',
      detail: nfe.xMotivo ?? undefined,
    });
    return 'rejected';
  }

  /**
   * Ends an open document in `ERROR` with the reason and raises the one
   * operator task. The claim on the status read by the caller decides who
   * does it when two reconciles race.
   */
  private static async failOpenDocument(
    doc: FiscalDocumentRecord,
    message: string,
    detail: Record<string, unknown>,
  ): Promise<ReconcileOutcome> {
    const claimed = await db.orm.public.FiscalDocument.where({ id: doc.id, status: doc.status as NfeStatus }).updateAll({
      status: 'ERROR',
      sefazMessage: message,
      lastResponseJson: toJson({ failure: detail, at: new Date().toISOString() }),
      updatedAt: new Date(),
    });
    if (claimed.length === 0) return 'noop';
    await raiseAdminTask({
      orderId: doc.orderId,
      fiscalDocumentId: doc.id,
      title: 'NF-e não pôde ser emitida',
      detail: message,
    });
    return 'error';
  }

  /**
   * Fetches the authorized XML and DANFE and uploads both (encrypted) to S3, persisting the object keys.
   * A file missing from the answer is recovered from the provider's own XML/DANFE endpoint. Returns whether
   * BOTH keys are stored: the buyer e-mail waits for that (fix-nfe-danfe-before-buyer-email). The provider's
   * links expire, so they are no fallback for the buyer. A failure never un-authorizes the document; it
   * raises an `AdminTask` unless `raiseTask` is false (the cron retry, so it does not repeat the task).
   */
  static async storeFiles(
    ref: string,
    knownDoc?: FiscalDocumentRecord,
    inlineNfe?: DadosJahNfeConsultResult,
    options: { raiseTask?: boolean } = {},
  ): Promise<boolean> {
    const doc =
      knownDoc ?? ((await db.orm.public.FiscalDocument.first({ ref })) as FiscalDocumentRecord | null);
    if (!doc || !doc.chave) return false;

    const xmlKey = `nfe/${doc.chave}.xml`;
    const danfeKey = `nfe/${doc.chave}.pdf`;
    let hasXml = Boolean(doc.xmlS3Key);
    let hasDanfe = Boolean(doc.danfeS3Key);
    const patch: Record<string, unknown> = { updatedAt: new Date() };

    // Each step has its own try: a failed XML recovery must not skip the DANFE one (or the reverse).
    let nfe: DadosJahNfeConsultResult | undefined;
    try {
      nfe =
        inlineNfe && (inlineNfe.xml || inlineNfe.pdf || inlineNfe.xmlLink)
          ? inlineNfe
          : (await DadosJahService.consult({ idExternal: ref })).NFe?.[0];
    } catch (err) {
      logError('fiscal.storeFiles', `consulting ${ref} failed`, err);
    }
    if (!hasXml) {
      try {
        const xml = nfe?.xml || (await DadosJahService.xml({ idExternal: ref })).NFe?.[0]?.xml;
        if (xml) {
          await this.putEncryptedFile(xmlKey, decodeXmlContent(xml), 'application/xml');
          patch.xmlS3Key = xmlKey;
          hasXml = true;
        }
      } catch (err) {
        logError('fiscal.storeFiles', `storing the XML of ${ref} failed`, err);
      }
    }
    if (!hasDanfe) {
      try {
        const pdf = nfe?.pdf || (await DadosJahService.danfe({ idExternal: ref })).NFe?.[0]?.pdf;
        if (pdf) {
          await this.putEncryptedFile(danfeKey, Buffer.from(pdf, 'base64'), 'application/pdf');
          patch.danfeS3Key = danfeKey;
          hasDanfe = true;
        }
      } catch (err) {
        logError('fiscal.storeFiles', `storing the DANFE of ${ref} failed`, err);
      }
    }
    if (nfe?.xmlLink) patch.xmlUrl = nfe.xmlLink;

    // Whatever was stored before a failure is kept.
    if (Object.keys(patch).length > 1) {
      await db.orm.public.FiscalDocument.where({ id: doc.id }).update(patch);
    }
    const complete = hasXml && hasDanfe;
    if (complete && Object.keys(patch).length > 1) {
      // A retry finished the job: the earlier "files not stored" task no longer needs the admin.
      await db.orm.public.AdminTask.where({ fiscalDocumentId: doc.id, status: 'OPEN', title: FILES_MISSING_TASK_TITLE })
        .updateAll({ status: 'RESOLVED', resolvedAt: new Date(), updatedAt: new Date() });
    }
    if (!complete && options.raiseTask !== false) {
      await raiseAdminTask({
        orderId: doc.orderId,
        fiscalDocumentId: doc.id,
        title: FILES_MISSING_TASK_TITLE,
        detail:
          'A nota está autorizada, mas o XML ou o DANFE ainda não foram baixados. O sistema tenta de novo sozinho por até 7 dias; o e-mail ao cliente sai quando os dois estiverem guardados. Se continuar aberta depois disso, baixe o DANFE no painel da Dados Jah e envie ao cliente.',
      });
    }
    return complete;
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

  /** Encrypts a fiscal document with the active keyring version and writes it to object storage with `key-version` metadata. */
  private static async putEncryptedFile(key: string, plaintext: Buffer, contentType: string): Promise<void> {
    const encrypted = encryptFiscalDoc(plaintext, process.env.FISCAL_DOCS_ENCRYPTION_KEYS ?? '');
    await S3Service.putObject(key, encrypted.body, contentType, {
      metadata: { [FISCAL_KEY_VERSION_METADATA]: encrypted.keyVersion },
    });
  }

  /** Fetches and decrypts a fiscal file from object storage using its recorded `key-version` metadata. */
  static async readEncryptedFile(key: string): Promise<Buffer> {
    const { body, metadata } = await S3Service.getObjectWithMetadata(key);
    const keyVersion = metadata[FISCAL_KEY_VERSION_METADATA] ?? '';
    return decryptFiscalDoc(body, keyVersion, process.env.FISCAL_DOCS_ENCRYPTION_KEYS ?? '');
  }

  /** Stores a manual NF-e's XML and DANFE under the usual `nfe/<chave>.*` keys (overwriting on a replacement). */
  private static async storeManualFiles(
    chave: string,
    input: { xml: Buffer; danfePdf: Buffer },
  ): Promise<{ xmlS3Key: string; danfeS3Key: string }> {
    const xmlS3Key = `nfe/${chave}.xml`;
    const danfeS3Key = `nfe/${chave}.pdf`;
    await this.putEncryptedFile(xmlS3Key, input.xml, 'application/xml');
    await this.putEncryptedFile(danfeS3Key, input.danfePdf, 'application/pdf');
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
    if (!canEmitNfe(order.status)) {
      throw new ConflictError('O pedido ainda não foi pago: anexe a NF-e depois da aprovação do pagamento.');
    }

    const docs = (await db.orm.public.FiscalDocument.where({ orderId }).all()) as FiscalDocumentRecord[];
    const active = pickActive(docs);
    if (active?.status === 'AUTHORIZED') throw new ConflictError('Este pedido já tem uma NF-e autorizada.');
    // An emission still open may yet be authorized, which would leave two NF-e
    // for one order; once it is stuck past the threshold the admin may replace it.
    const stuckActive = active !== null && isNfeStuck(active) ? active : null;
    if (active && OPEN_STATUSES.includes(active.status) && !stuckActive) {
      throw new ConflictError(
        'Há uma emissão de NF-e em andamento na Dados Jah para este pedido. Aguarde o resultado antes de anexar uma NF-e emitida por fora.',
      );
    }

    const { nfe, danfeChaveFound } = await this.readManualNfe(order as Record<string, unknown>, input);
    await this.assertChaveUnused(nfe.chave);
    const keys = await this.storeManualFiles(nfe.chave, input);

    if (stuckActive) {
      // Close the stuck document first, claiming the status read above: if the
      // provider authorized it in the meantime the claim is empty and the first
      // `AUTHORIZED` wins; if we win, a late provider answer finds the status
      // changed and is dropped by `reconcile`.
      const closed = await db.orm.public.FiscalDocument.where({ id: stuckActive.id, status: stuckActive.status as NfeStatus }).updateAll({
        status: 'ERROR',
        sefazMessage: 'Substituída por uma NF-e anexada manualmente.',
        updatedAt: new Date(),
      });
      if (closed.length === 0) {
        throw new ConflictError('A emissão desta NF-e acabou de mudar de estado. Recarregue a página.');
      }
    }

    let fiscalDocument: FiscalDocumentRecord;
    try {
      fiscalDocument = (await db.orm.public.FiscalDocument.create({
        id: crypto.randomUUID(),
        orderId,
        ref: `manual-${nfe.chave}`,
        status: 'AUTHORIZED',
        source: 'MANUAL',
        ...this.manualDocumentFields(nfe, keys),
        createdAt: new Date(),
      })) as FiscalDocumentRecord;
    } catch (err) {
      if ((err as { code?: string })?.code === '23505') {
        throw new ConflictError('Esta NF-e já está registrada em um pedido.');
      }
      throw err;
    }

    if (active) {
      await db.orm.public.FiscalDocument.where({ id: active.id }).update({
        supersededById: fiscalDocument.id,
        updatedAt: new Date(),
      });
    }
    await this.notifyBuyerIfAuthorized(fiscalDocument.id, orderId);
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
    // An open shipment with a SuperFrete order has a label, bought with this chave, waiting for confirmation.
    const hasLabel = Boolean(
      shipment
      && shipment.status !== 'CANCELLED'
      && (shipment.superfreteOrderId || !['DRAFT', 'QUOTE_LOCKED'].includes(shipment.status)),
    );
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
      await this.notifyBuyerIfAuthorized(fiscalDocument.id, orderId);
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
    await this.notifyBuyerIfAuthorized(fiscalDocument.id, orderId);
    return { fiscalDocument, danfeChaveFound, previousChave: active.chave };
  }

  /** The order's active (newest non-superseded, non-`CANCELLED`) `FiscalDocument`, or `null`. */
  static async getActiveDocument(orderId: string): Promise<FiscalDocumentRecord | null> {
    const docs = (await db.orm.public.FiscalDocument.where({ orderId }).all()) as FiscalDocumentRecord[];
    return pickActive(docs);
  }

  /**
   * DANFE URL of the order's active `AUTHORIZED` document — points to the
   * customer decrypting route when stored in object storage (falling back to a
   * legacy provider URL only when no object key exists), or `null` when none.
   */
  static async authorizedDanfeUrl(orderId: string): Promise<string | null> {
    const active = await this.getActiveDocument(orderId);
    if (active?.status !== 'AUTHORIZED') return null;
    const key = active.danfeS3Key as string | null | undefined;
    if (key) return `/api/orders/${orderId}/danfe`;
    return (active.danfeUrl as string | null | undefined) ?? null;
  }

  /**
   * Decrypts an order's NF-e XML or DANFE PDF for an admin download route.
   * Accepts an optional `documentId` for historical/superseded documents listed
   * in `/admin/nfe`; defaults to the order's active fiscal document.
   */
  static async getAdminFileDownload(
    orderId: string,
    kind: 'xml' | 'danfe',
    documentId?: string,
  ): Promise<{ body: Buffer; contentType: string; filename: string }> {
    const doc = documentId
      ? ((await db.orm.public.FiscalDocument.where({ id: documentId, orderId }).first()) as FiscalDocumentRecord | null)
      : await this.getActiveDocument(orderId);
    if (!doc) throw new NotFoundError('Documento fiscal não encontrado.');

    const key = (kind === 'xml' ? doc.xmlS3Key : doc.danfeS3Key) as string | null | undefined;
    if (!key) throw new NotFoundError('Arquivo fiscal não encontrado.');

    const body = await this.readEncryptedFile(key);
    const baseName = doc.chave ?? orderId;
    return kind === 'xml'
      ? { body, contentType: 'application/xml', filename: `nfe-${baseName}.xml` }
      : { body, contentType: 'application/pdf', filename: `danfe-${baseName}.pdf` };
  }

  /**
   * Atomically claims `buyerNotifiedAt` on an `AUTHORIZED` `FiscalDocument` and
   * emails the buyer once (`nfe-authorized-emails-buyer`). Never rolls back the
   * authorization if sending fails: logs, clears `buyerNotifiedAt` so a retry
   * can send it, and raises an `AdminTask`.
   */
  static async notifyBuyerIfAuthorized(fiscalDocumentId: string, orderId: string): Promise<boolean> {
    const order = await db.orm.public.Order.where({ id: orderId }).first();
    if (!order || !canEmitNfe(order.status)) {
      return false;
    }

    const claimPlan = db.raw.sql`
      UPDATE "FiscalDocument"
      SET "buyerNotifiedAt" = NOW(), "updatedAt" = NOW()
      WHERE "id" = ${fiscalDocumentId}
        AND "status" = 'AUTHORIZED'
        AND "buyerNotifiedAt" IS NULL
        AND "danfeS3Key" IS NOT NULL
        AND "xmlS3Key" IS NOT NULL
      RETURNING "id"
    `
      .returnsRow({ id: 'pg/text@1' })
      .build();

    let claimed = false;
    for await (const _row of db.runtime().query(claimPlan)) claimed = true;
    if (!claimed) return false;

    try {
      await sendNfeAuthorizedEmail(orderId);
      return true;
    } catch (err) {
      logError('fiscal.notifyBuyer', `failed to send NF-e email for order ${orderId} (doc ${fiscalDocumentId})`, err);
      try {
        const currentDoc = await db.orm.public.FiscalDocument.where({ id: fiscalDocumentId }).first();
        await db.orm.public.FiscalDocument.where({ id: fiscalDocumentId }).update({
          buyerNotifiedAt: null,
          retryCount: (currentDoc?.retryCount ?? 0) + 1,
          updatedAt: new Date(),
        });
      } catch (clearErr) {
        logError('fiscal.notifyBuyer', `failed to clear buyerNotifiedAt for doc ${fiscalDocumentId}`, clearErr);
      }
      try {
        await AdminTaskService.raise('NFE_EMISSION_FAILED', {
          orderId,
          fiscalDocumentId,
          title: 'Falha ao enviar NF-e por e-mail ao comprador',
          detail: err instanceof Error ? err.message : 'Falha ao enviar e-mail da NF-e ao comprador.',
        });
      } catch (taskErr) {
        logError('fiscal.notifyBuyer', `failed to raise AdminTask for doc ${fiscalDocumentId}`, taskErr);
      }
      return false;
    }
  }

  /**
   * Decrypts the DANFE PDF or NF-e XML for the customer who owns a paid order
   * with an `AUTHORIZED` document. Returns `NotFoundError` for another
   * customer's order so order IDs cannot be enumerated.
   */
  private static async getCustomerFileDownload(
    userId: string,
    orderId: string,
    kind: 'danfe' | 'xml',
  ): Promise<{ body: Buffer; contentType: 'application/pdf' | 'application/xml'; filename: string }> {
    const order = await db.orm.public.Order.where({ id: orderId }).first();
    if (!order || order.userId !== userId) {
      throw new NotFoundError('Pedido não encontrado.');
    }
    if (!canEmitNfe(order.status)) {
      throw new NotFoundError(
        kind === 'xml' ? 'XML não disponível para este pedido.' : 'DANFE não disponível para este pedido.',
      );
    }

    const doc = await this.getActiveDocument(orderId);
    const key = (kind === 'xml' ? doc?.xmlS3Key : doc?.danfeS3Key) as string | null | undefined;
    if (!doc || doc.status !== 'AUTHORIZED' || !key) {
      throw new NotFoundError(kind === 'xml' ? 'XML não encontrado.' : 'DANFE não encontrado.');
    }

    const body = await this.readEncryptedFile(key);
    const baseName = doc.chave ?? orderId;
    return kind === 'xml'
      ? { body, contentType: 'application/xml', filename: `nfe-${baseName}.xml` }
      : { body, contentType: 'application/pdf', filename: `danfe-${baseName}.pdf` };
  }

  static getCustomerDanfeDownload(
    userId: string,
    orderId: string,
  ): Promise<{ body: Buffer; contentType: 'application/pdf'; filename: string }> {
    return this.getCustomerFileDownload(userId, orderId, 'danfe') as Promise<{
      body: Buffer;
      contentType: 'application/pdf';
      filename: string;
    }>;
  }

  static getCustomerXmlDownload(
    userId: string,
    orderId: string,
  ): Promise<{ body: Buffer; contentType: 'application/xml'; filename: string }> {
    return this.getCustomerFileDownload(userId, orderId, 'xml') as Promise<{
      body: Buffer;
      contentType: 'application/xml';
      filename: string;
    }>;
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
