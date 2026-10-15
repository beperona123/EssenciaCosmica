/** A valid 44-digit chave for fixtures. */
export const NFE_PROC_CHAVE = '35261011222333000181550010000000101123456780';

export interface NfeProcFixture {
  chave?: string;
  /** The chave in `infNFe@Id`, when a test needs it to differ from the protocol's. */
  idChave?: string;
  mod?: string;
  tpAmb?: string;
  cnpj?: string;
  /** `null` drops the `dest` block. */
  cpf?: string | null;
  vNF?: string;
  cStat?: string;
  withProtocol?: boolean;
}

/**
 * A minimal but structurally real authorized `nfeProc` (NF-e 4.00 layout), as
 * the government's emitter exports it — for the manual NF-e upload
 * (`manual-fulfilment` D2). Defaults match the seeded store (CNPJ
 * 11222333000181), buyer (CPF 12345678909) and a R$ 115,00 order.
 */
export function nfeProcXml(over: NfeProcFixture = {}): string {
  const chave = over.chave ?? NFE_PROC_CHAVE;
  const dest = over.cpf === null ? '' : `<dest><CPF>${over.cpf ?? '12345678909'}</CPF><xNome>Maria Silva</xNome></dest>`;
  const prot = over.withProtocol === false ? '' : `
  <protNFe versao="4.00">
    <infProt>
      <tpAmb>${over.tpAmb ?? '2'}</tpAmb>
      <chNFe>${chave}</chNFe>
      <dhRecbto>2026-10-14T10:00:00-03:00</dhRecbto>
      <nProt>135260000012345</nProt>
      <cStat>${over.cStat ?? '100'}</cStat>
      <xMotivo>Autorizado o uso da NF-e</xMotivo>
    </infProt>
  </protNFe>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<nfeProc versao="4.00" xmlns="http://www.portalfiscal.inf.br/nfe">
  <NFe xmlns="http://www.portalfiscal.inf.br/nfe">
    <infNFe Id="NFe${over.idChave ?? chave}" versao="4.00">
      <ide><cUF>35</cUF><mod>${over.mod ?? '55'}</mod><serie>1</serie><nNF>10</nNF><tpAmb>${over.tpAmb ?? '2'}</tpAmb></ide>
      <emit><CNPJ>${over.cnpj ?? '11222333000181'}</CNPJ><xNome>Essência Cósmica LTDA</xNome></emit>
      ${dest}
      <total><ICMSTot><vNF>${over.vNF ?? '115.00'}</vNF></ICMSTot></total>
    </infNFe>
  </NFe>${prot}
</nfeProc>`;
}

/**
 * A minimal one-page DANFE PDF that prints `chave` in groups of four, as the
 * DANFE layout does; `chave: null` prints none (a PDF whose text the
 * best-effort check can't read).
 */
export function danfePdfBytes(chave: string | null = NFE_PROC_CHAVE): Buffer {
  const text = chave ? chave.match(/.{4}/g)!.join(' ') : 'DANFE';
  const content = `BT /F1 9 Tf 300 640 Td (${text}) Tj ET`;
  return Buffer.from(
    `%PDF-1.4\n4 0 obj\n<< /Length ${content.length} >>\nstream\n${content}\nendstream\nendobj\n%%EOF\n`,
    'latin1',
  );
}
