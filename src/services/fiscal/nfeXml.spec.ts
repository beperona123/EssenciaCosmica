import { ValidationError } from '@/lib/errors';
import { checkManualNfe, parseAuthorizedNfe } from './nfeXml';
import { NFE_PROC_CHAVE, nfeProcXml } from '../../../tests/nfeProcFixture';

const CHAVE = NFE_PROC_CHAVE;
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
