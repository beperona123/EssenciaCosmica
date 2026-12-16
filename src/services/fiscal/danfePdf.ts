import { constants, inflateSync } from 'zlib';

// Limite por stream PDF inflado para evitar exaustão de memória por deflate bomb
export const MAX_INFLATED_STREAM_BYTES = 4 * 1024 * 1024;

export function isPdf(file: Buffer): boolean {
  return file.subarray(0, 5).toString('latin1') === '%PDF-';
}

// Captura strings literais (...) com escape ou hexadecimais <...> do stream PDF
const TEXT_STRING = /\(((?:\\.|[^\\)])*)\)|<([0-9A-Fa-f\s]+)>/g;
const STREAM_START = /stream\r?\n/g;

// Extrai apenas dígitos de strings de texto no stream (ignora coordenadas e tamanhos)
function textDigits(content: string): string {
  const parts: string[] = [];
  for (const match of content.matchAll(TEXT_STRING)) {
    if (match[1] !== undefined) {
      parts.push(match[1]);
    } else if (match[2] !== undefined) {
      const hex = match[2].replace(/\s/g, '');
      if (hex.length % 2 === 0) parts.push(Buffer.from(hex, 'hex').toString('latin1'));
    }
  }
  return parts.join('').replace(/\D/g, '');
}

function contents(pdf: Buffer): string[] {
  const raw = pdf.toString('latin1');
  const out = [raw];
  for (const match of raw.matchAll(STREAM_START)) {
    const start = match.index + match[0].length;
    const end = raw.indexOf('endstream', start);
    if (end < 0) break;
    try {
      const inflated = inflateSync(pdf.subarray(start, end), {
        finishFlush: constants.Z_SYNC_FLUSH,
        maxOutputLength: MAX_INFLATED_STREAM_BYTES,
      });
      out.push(inflated.toString('latin1'));
    } catch {
      // Stream não-Flate (já coberto no texto bruto), corrompido ou acima de MAX_INFLATED_STREAM_BYTES
    }
  }
  return out;
}

/**
 * Verificação best-effort se o DANFE exibe a chave da NF-e como texto.
 * Retornar `false` não invalida o PDF (o emissor pode desenhar dígitos via mapa de fonte); o caller apenas avisa o admin.
 */
export function danfeMentionsChave(pdf: Buffer, chave: string): boolean {
  return contents(pdf).some((content) => textDigits(content).includes(chave));
}
