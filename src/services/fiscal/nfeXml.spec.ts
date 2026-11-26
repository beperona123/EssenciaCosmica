import { ValidationError } from '@/lib/errors';
import { checkManualNfe, parseAuthorizedNfe } from './nfeXml';
import fs from 'fs';
import path from 'path';
import { NFE_PROC_CHAVE, nfeProcXml } from '../../../tests/nfeProcFixture';

const fixture = (name: string) => fs.readFileSync(path.join(process.cwd(), 'tests/fixtures/nfe', name), 'utf8');

const CHAVE = NFE_PROC_CHAVE;
const INVALID_CHAVE_SENTENCE =
  'A chave de acesso da NF-e não é válida (o dígito verificador não confere). Confira se o arquivo XML é o da nota certa.';
const nfeProc = nfeProcXml;

const EXPECTED = { storeCnpj: '11.222.333/0001-81', recipientCpf: '123.456.789-09', orderTotal: 115, isProductionTier: false };

function parsed(xml: string) {
  const result = parseAuthorizedNfe(xml);
  if (!result.ok) throw result.error;
  return result.value;
}

describe('parseAuthorizedNfe', () => {
  it('reads chave, número, série, protocol, environment, emitter, recipient and total from a valid nfeProc', () => {
    expect(parsed(nfeProc())).toEqual({
      chave: CHAVE,
      numero: '10',
      serie: '1',
      protocolo: '135260000012345',
      tpAmb: '2',
      emitCnpj: '11222333000181',
      destCpf: '12345678909',
      destCnpj: null,
      total: 115,
      authorizedAt: '2026-10-14T10:00:00-03:00',
    });
  });

  it('keeps leading zeros in document numbers (values are read as text, never as numbers)', () => {
    const nfe = parsed(nfeProc({ cnpj: '01222333000181', cpf: '01234567890' }));
    expect(nfe.emitCnpj).toBe('01222333000181');
    expect(nfe.destCpf).toBe('01234567890');
  });

  it.each([
    ['not XML at all', 'isto não é um XML'],
    ['an NF-e without the authorization protocol (unsigned/unsent)', nfeProc({ withProtocol: false })],
    ['a protocol that is not an authorization (cStat 110, denied)', nfeProc({ cStat: '110' })],
    ['a modelo 65 (NFC-e) document', nfeProc({ mod: '65' })],
    ['a chave that is not 44 digits', nfeProc({ chave: '123', idChave: '123' })],
    ['a protocol chave that differs from infNFe@Id', nfeProc({ idChave: CHAVE.replace(/0$/, '9') })],
    ['a DOCTYPE (entity expansion is never processed)', `<!DOCTYPE x [<!ENTITY a "aaaa">]>${nfeProc()}`],
  ])('rejects %s', (_label, xml) => {
    const result = parseAuthorizedNfe(xml);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBeInstanceOf(ValidationError);
  });
});

describe('checkManualNfe', () => {
  it('accepts an XML that matches the store, the buyer, the total and the tier', () => {
    expect(checkManualNfe(parsed(nfeProc()), EXPECTED).ok).toBe(true);
  });

  it.each([
    ['wrong emitter CNPJ', nfeProc({ cnpj: '99888777000166' }), 'CNPJ do emitente'],
    ['wrong recipient CPF', nfeProc({ cpf: '98765432100' }), 'CPF do destinatário'],
    ['no recipient CPF', nfeProc({ cpf: null }), 'CPF do destinatário'],
    ['wrong total', nfeProc({ vNF: '114.99' }), 'valor total'],
  ])('rejects a %s, naming the mismatch', (_label, xml, named) => {
    const result = checkManualNfe(parsed(xml), EXPECTED);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.message).toContain(named);
    }
  });

  // Real-app QA 2026-10-19: the admin saw "R$ 99.00 … R$ 139.70". Only the substring
  // "valor total" was asserted above, so the number format was never checked.
  it('writes both totals in reais, pt-BR style', () => {
    const result = checkManualNfe(parsed(nfeProc({ vNF: '1234.5' })), EXPECTED);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.message.replace(/\s/g, ' ')).toBe(
        'O valor total da NF-e (R$ 1.234,50) difere do total do pedido (R$ 115,00).',
      );
    }
  });

  // fix-manual-nfe-chave-check-digit: the 44th digit is the modulo-11 check digit of the first 43
  // (weights 2..9 from the right, cycling). Valid chave = NFE_PROC_CHAVE (DV 0).
  it('refuses a chave that differs from a valid one only in the 44th digit, with a fixed sentence that does not repeat it', () => {
    const wrong = CHAVE.replace(/0$/, '1');
    const result = checkManualNfe(parsed(nfeProc({ chave: wrong, idChave: wrong })), EXPECTED);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.message).toBe(INVALID_CHAVE_SENTENCE);
      expect(result.error.message).not.toMatch(/\d{6}/);
    }
  });

  // Weighted sum 462 = 42 * 11 -> remainder 0 -> 11 - 0 = 11 -> DV 0.
  // Weighted sum 474 = 43 * 11 + 1 -> remainder 1 -> 11 - 1 = 10 -> DV 0.
  it.each([
    ['11 maps to 0 (remainder 0)', '3526101122233300018155001000000001112345678'],
    ['10 maps to 0 (remainder 1)', '3526101122233300018155001000000005112345678'],
  ])('accepts a chave whose computed check digit is %s', (_label, first43) => {
    const valid = `${first43}0`;
    expect(checkManualNfe(parsed(nfeProc({ chave: valid, idChave: valid })), EXPECTED).ok).toBe(true);
    const wrong = `${first43}1`;
    expect(checkManualNfe(parsed(nfeProc({ chave: wrong, idChave: wrong })), EXPECTED).ok).toBe(false);
  });

  it('rejects a homologação XML in production', () => {
    const result = checkManualNfe(parsed(nfeProc({ tpAmb: '2' })), { ...EXPECTED, isProductionTier: true });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.message).toContain('homologação');
  });

  it('accepts a production XML in production, and a homologação XML outside it', () => {
    expect(checkManualNfe(parsed(nfeProc({ tpAmb: '1' })), { ...EXPECTED, isProductionTier: true }).ok).toBe(true);
    expect(checkManualNfe(parsed(nfeProc({ tpAmb: '2' })), EXPECTED).ok).toBe(true);
  });
});

// fix-manual-nfe-xml-validation: real files people upload (AD23). Fixtures are
// anonymized copies of documents issued on 2026-11-17 (Nota Fiscal Fácil app)
// plus a national NFS-e in the portal's shape.
describe('parseAuthorizedNfe with real documents', () => {
  const refusal = (xml: string) => {
    const result = parseAuthorizedNfe(xml);
    expect(result.ok).toBe(false);
    return result.ok ? '' : result.error.message;
  };

  it('names a service invoice (NFS-e) and asks for the product NF-e', () => {
    expect(refusal(fixture('nfse-national-anonymized.xml'))).toBe(
      'Este arquivo é uma NFS-e, nota de serviço. Anexe a NF-e de produto, modelo 55.',
    );
  });

  it('names an NFC-e (model 65)', () => {
    expect(refusal(fixture('nfce-model65-anonymized.xml'))).toBe(
      'Este arquivo é uma NFC-e (cupom fiscal, modelo 65). Anexe a NF-e de produto, modelo 55.',
    );
  });

  it('names a bare <NFe> without the authorization protocol', () => {
    const real = fixture('nff-model55-anonymized.xml');
    const bare = real.slice(real.indexOf('<NFe'), real.indexOf('</NFe>') + '</NFe>'.length);
    expect(refusal(`<?xml version="1.0" encoding="UTF-8"?>${bare}`)).toBe(
      'Este arquivo é a NF-e sem o protocolo de autorização. Baixe o XML autorizado (com protNFe) e anexe esse.',
    );
  });

  it('reads the anonymized real model-55 NF-e and it passes the order checks', () => {
    const nfe = parsed(fixture('nff-model55-anonymized.xml'));
    expect(nfe).toMatchObject({ emitCnpj: '11222333000181', destCpf: '52998224725', total: 63.9, tpAmb: '1' });
    expect(
      checkManualNfe(nfe, { storeCnpj: '11.222.333/0001-81', recipientCpf: '529.982.247-25', orderTotal: 63.9, isProductionTier: true }).ok,
    ).toBe(true);
  });

  it('accepts a recipient identified by CNPJ, and the check names it', () => {
    const xml = nfeProc().replace(/<dest>([\s\S]*?)<CPF>\d+<\/CPF>/, '<dest>$1<CNPJ>44555666000177</CNPJ>');
    const nfe = parsed(xml);
    expect(nfe.destCpf).toBeNull();
    expect(nfe.destCnpj).toBe('44555666000177');
    const result = checkManualNfe(nfe, EXPECTED);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.message).toBe('O destinatário da NF-e é um CNPJ (44555666000177); este pedido é de uma pessoa física (CPF).');
    }
  });
});

