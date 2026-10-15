import { deflateSync } from 'zlib';
import { MAX_INFLATED_STREAM_BYTES, danfeMentionsChave, isPdf } from './danfePdf';

const CHAVE = '35261011222333000181550010000000101123456780';
const GROUPS = CHAVE.match(/.{4}/g)!;

/** A one-page PDF whose content stream is `content`, optionally Flate-compressed. */
function pdf(content: string, { compressed = false } = {}): Buffer {
  const body = compressed ? deflateSync(Buffer.from(content, 'latin1')) : Buffer.from(content, 'latin1');
  const dict = compressed ? `<< /Length ${body.length} /Filter /FlateDecode >>` : `<< /Length ${body.length} >>`;
  return Buffer.concat([
    Buffer.from(`%PDF-1.4\n4 0 obj\n${dict}\nstream\n`, 'latin1'),
    body,
    Buffer.from('\nendstream\nendobj\n%%EOF\n', 'latin1'),
  ]);
}

describe('isPdf', () => {
  it('recognizes the %PDF- header and nothing else', () => {
    expect(isPdf(pdf('BT ET'))).toBe(true);
    expect(isPdf(Buffer.from('<nfeProc/>'))).toBe(false);
    expect(isPdf(Buffer.alloc(0))).toBe(false);
  });
});

describe('danfeMentionsChave', () => {
  it('finds the chave printed in groups of four, as the DANFE layout does', () => {
    expect(danfeMentionsChave(pdf(`BT /F1 9 Tf 300 640 Td (${GROUPS.join(' ')}) Tj ET`), CHAVE)).toBe(true);
  });

  it('finds it inside a Flate-compressed content stream', () => {
    expect(danfeMentionsChave(pdf(`BT /F1 9 Tf 300 640 Td (${GROUPS.join(' ')}) Tj ET`, { compressed: true }), CHAVE)).toBe(true);
  });

  it('finds it when each group is a separate text operation', () => {
    const ops = GROUPS.map((g, i) => `${300 + i * 22} 640 Td (${g}) Tj`).join(' ');
    expect(danfeMentionsChave(pdf(`BT /F1 9 Tf ${ops} ET`, { compressed: true }), CHAVE)).toBe(true);
  });

  it('finds it in a hex-encoded text string', () => {
    const hex = Buffer.from(GROUPS.join(' '), 'latin1').toString('hex').toUpperCase();
    expect(danfeMentionsChave(pdf(`BT /F1 9 Tf <${hex}> Tj ET`), CHAVE)).toBe(true);
  });

  it('does not find a chave the PDF does not print (another NF-e, or text drawn through a font map)', () => {
    const other = CHAVE.replace(/0$/, '9');
    expect(danfeMentionsChave(pdf(`BT /F1 9 Tf (${other}) Tj ET`, { compressed: true }), CHAVE)).toBe(false);
    expect(danfeMentionsChave(pdf('BT /F1 9 Tf <0012003400560078> Tj ET'), CHAVE)).toBe(false);
  });

  it('ignores digits that are not text, such as coordinates and sizes', () => {
    const coordinates = GROUPS.map((g) => `${g} 0 Td`).join(' ');
    expect(danfeMentionsChave(pdf(`BT /F1 9 Tf ${coordinates} (DANFE) Tj ET`), CHAVE)).toBe(false);
  });

  it('skips a stream that would inflate past the cap — a deflate bomb is never expanded', () => {
    // Padding past the cap, then the chave: found only if the whole stream were inflated.
    const padding = ' '.repeat(MAX_INFLATED_STREAM_BYTES + 1024);
    const oversized = pdf(`${padding}BT /F1 9 Tf (${GROUPS.join(' ')}) Tj ET`, { compressed: true });
    expect(danfeMentionsChave(oversized, CHAVE)).toBe(false);
  });

  it('still reads the streams after a skipped one', () => {
    const bomb = deflateSync(Buffer.alloc(MAX_INFLATED_STREAM_BYTES * 4, 0x20));
    const text = deflateSync(Buffer.from(`BT /F1 9 Tf (${GROUPS.join(' ')}) Tj ET`, 'latin1'));
    const file = Buffer.concat([
      Buffer.from(`%PDF-1.4\n4 0 obj\n<< /Length ${bomb.length} /Filter /FlateDecode >>\nstream\n`, 'latin1'),
      bomb,
      Buffer.from(`\nendstream\nendobj\n5 0 obj\n<< /Length ${text.length} /Filter /FlateDecode >>\nstream\n`, 'latin1'),
      text,
      Buffer.from('\nendstream\nendobj\n%%EOF\n', 'latin1'),
    ]);
    expect(danfeMentionsChave(file, CHAVE)).toBe(true);
  });

  it('survives a corrupt compressed stream', () => {
    const broken = Buffer.concat([
      Buffer.from('%PDF-1.4\n4 0 obj\n<< /Length 9 /Filter /FlateDecode >>\nstream\n', 'latin1'),
      Buffer.from('not-zlib!', 'latin1'),
      Buffer.from('\nendstream\nendobj\n%%EOF\n', 'latin1'),
    ]);
    expect(danfeMentionsChave(broken, CHAVE)).toBe(false);
  });
});
