import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { ValidationError } from '@/lib/errors';
import { err, ok, type Result } from '@/lib/result';
import { SEFAZ_AUTHORIZED_CSTATS } from './sefazStatus';

export interface ManualNfe {
  chave: string;
  numero: string;
  serie: string;
  protocolo: string;
  // '1' = produção, '2' = homologação
  tpAmb: '1' | '2';
  emitCnpj: string;
  destCpf: string | null;
  destCnpj: string | null;
  total: number;
  authorizedAt: string | null;
}

export interface ManualNfeExpectation {
  storeCnpj: string;
  recipientCpf: string;
  orderTotal: number;
  isProductionTier: boolean;
}

type Node = Record<string, unknown>;

// Mantém valores como string para preservar zeros à esquerda em CNPJ/CPF/chave e bloqueia expansão de entidades/DOCTYPE
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  parseTagValue: false,
  parseAttributeValue: false,
  removeNSPrefix: true,
  processEntities: false,
  trimValues: true,
});

const digits = (value: string): string => value.replace(/\D/g, '');
const brl = (value: number): string => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

function child(node: unknown, name: string): Node | undefined {
  if (!node || typeof node !== 'object') return undefined;
  const value = (node as Node)[name];
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Node) : undefined;
}

function text(node: unknown, name: string): string | undefined {
  if (!node || typeof node !== 'object') return undefined;
  const value = (node as Node)[name];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function invalid(message: string): Result<never, ValidationError> {
  return err(new ValidationError(message));
}

/**
 * Lê uma NF-e autorizada (modelo 55) a partir do XML `nfeProc` (`NFe/infNFe` + `protNFe/infProt`).
 * A assinatura XML não é validada aqui; o protocolo SEFAZ e as checagens de CNPJ/CPF/total em `checkManualNfe` barram uploads errados.
 */
export function parseAuthorizedNfe(xml: string): Result<ManualNfe, ValidationError> {
  if (/<!DOCTYPE/i.test(xml)) return invalid('O XML não pode conter DOCTYPE.');
  if (XMLValidator.validate(xml) !== true) return invalid('O arquivo não é um XML válido.');

  const root = parser.parse(xml) as Node;
  // Nomeia os documentos errados mais comuns enviados por engano para orientar o admin
  if (child(root, 'NFSe') || child(root, 'DPS')) {
    return invalid('Este arquivo é uma NFS-e, nota de serviço. Anexe a NF-e de produto, modelo 55.');
  }
  const proc = child(root, 'nfeProc');
  if (!proc && child(child(root, 'NFe'), 'infNFe')) {
    return invalid(
      'Este arquivo é a NF-e sem o protocolo de autorização. Baixe o XML autorizado (com protNFe) e anexe esse.',
    );
  }
  const infNFe = child(child(proc, 'NFe'), 'infNFe');
  if (!infNFe) return invalid('O XML não é uma NF-e autorizada (nfeProc com NFe/infNFe).');
  if (text(child(infNFe, 'ide'), 'mod') === '65') {
    return invalid('Este arquivo é uma NFC-e (cupom fiscal, modelo 65). Anexe a NF-e de produto, modelo 55.');
  }

  const infProt = child(child(proc, 'protNFe'), 'infProt');
  if (!infProt) return invalid('O XML não traz o protocolo de autorização da SEFAZ (protNFe).');
  if (!SEFAZ_AUTHORIZED_CSTATS.includes(text(infProt, 'cStat') ?? '')) {
    return invalid(`O protocolo da SEFAZ não é de autorização (cStat ${text(infProt, 'cStat') ?? 'ausente'}).`);
  }

  const ide = child(infNFe, 'ide');
  if (text(ide, 'mod') !== '55') return invalid('O documento não é uma NF-e modelo 55.');

  const chave = text(infProt, 'chNFe') ?? '';
  const idChave = (text(infNFe, '@_Id') ?? '').replace(/^NFe/, '');
  if (!/^\d{44}$/.test(chave)) return invalid('A chave de acesso do protocolo não tem 44 dígitos.');
  if (idChave !== chave) return invalid('A chave do protocolo não corresponde à da NF-e (infNFe Id).');

  const tpAmb = text(ide, 'tpAmb');
  if (tpAmb !== '1' && tpAmb !== '2') return invalid('O ambiente da NF-e (tpAmb) é inválido.');

  const total = Number(text(child(child(infNFe, 'total'), 'ICMSTot'), 'vNF'));
  if (!Number.isFinite(total)) return invalid('O valor total da NF-e (vNF) é inválido.');

  const numero = text(ide, 'nNF');
  const serie = text(ide, 'serie');
  const protocolo = text(infProt, 'nProt');
  const emitCnpj = text(child(infNFe, 'emit'), 'CNPJ');
  if (!numero || !serie || !protocolo || !emitCnpj) {
    return invalid('A NF-e está incompleta (número, série, protocolo ou CNPJ do emitente ausente).');
  }

  return ok({
    chave,
    numero,
    serie,
    protocolo,
    tpAmb,
    emitCnpj,
    destCpf: text(child(infNFe, 'dest'), 'CPF') ?? null,
    destCnpj: text(child(infNFe, 'dest'), 'CNPJ') ?? null,
    total,
    authorizedAt: text(infProt, 'dhRecbto') ?? null,
  });
}

/** What the admin reads when a manual NF-e's access key does not check out. Fixed: it never repeats the key or the XML. */
export const INVALID_CHAVE_SENTENCE =
  'A chave de acesso da NF-e não é válida (o dígito verificador não confere). Confira se o arquivo XML é o da nota certa.';

/** Whether a 44-digit access key's last digit is the modulo-11 check digit of the first 43 (weights 2..9 from the right). */
export function isValidChaveDv(chave: string): boolean {
  if (!/^\d{44}$/.test(chave)) return false;
  let weight = 2;
  let sum = 0;
  for (let i = 42; i >= 0; i -= 1) {
    sum += Number(chave[i]) * weight;
    weight = weight === 9 ? 2 : weight + 1;
  }
  const rest = sum % 11;
  const dv = rest < 2 ? 0 : 11 - rest;
  return dv === Number(chave[43]);
}

/** Whether an uploaded NF-e belongs to this store, this buyer and this order (D2). */
export function checkManualNfe(nfe: ManualNfe, expected: ManualNfeExpectation): Result<ManualNfe, ValidationError> {
  if (digits(nfe.emitCnpj) !== digits(expected.storeCnpj)) {
    return invalid(`O CNPJ do emitente (${nfe.emitCnpj}) não é o da loja.`);
  }
  if (!isValidChaveDv(nfe.chave)) return invalid(INVALID_CHAVE_SENTENCE);
  if (!nfe.destCpf && nfe.destCnpj) {
    return invalid(`O destinatário da NF-e é um CNPJ (${nfe.destCnpj}); este pedido é de uma pessoa física (CPF).`);
  }
  if (!nfe.destCpf || digits(nfe.destCpf) !== digits(expected.recipientCpf)) {
    return invalid('O CPF do destinatário não é o do comprador deste pedido.');
  }
  if (Math.round(nfe.total * 100) !== Math.round(expected.orderTotal * 100)) {
    return invalid(`O valor total da NF-e (${brl(nfe.total)}) difere do total do pedido (${brl(expected.orderTotal)}).`);
  }
  if (expected.isProductionTier && nfe.tpAmb !== '1') {
    return invalid('Esta NF-e é de homologação; em produção, só NF-e emitida em produção é aceita.');
  }
  return ok(nfe);
}
