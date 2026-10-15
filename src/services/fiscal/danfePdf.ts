import { constants, inflateSync } from 'zlib';

/**
 * Largest a single PDF stream may inflate to before it is skipped. A DANFE's
 * content streams are a few KB to a few hundred KB; this cap keeps a small
 * deflate bomb (a few KB expanding to GB) from exhausting the replica's memory.
 */
export const MAX_INFLATED_STREAM_BYTES = 4 * 1024 * 1024;

/** Whether `file` starts with the PDF header. */
export function isPdf(file: Buffer): boolean {
  return file.subarray(0, 5).toString('latin1') === '%PDF-';
}

// A literal `( … )` string (with backslash escapes) or a hex `< … >` string.
const TEXT_STRING = /\(((?:\\.|[^\\)])*)\)|<([0-9A-Fa-f\s]+)>/g;
const STREAM_START = /stream\r?\n/g;

/** The digits of every text string in a content stream, in order — coordinates and sizes are not strings. */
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

/** The PDF itself plus every stream body that inflates (Flate), as text. */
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
      // Not Flate-compressed (its plain text is already in `raw`), corrupt, or
      // inflating past MAX_INFLATED_STREAM_BYTES (a deflate bomb): nothing to add.
    }
  }
  return out;
}

/**
 * Best-effort: whether the DANFE prints the NF-e's chave as text
 * (`manual-fulfilment` D2). A `false` doesn't prove the PDF is wrong, since
 * an emitter can draw text through a font map that keeps the digits out of
 * the content stream. The caller warns the admin and never refuses on it.
 */
export function danfeMentionsChave(pdf: Buffer, chave: string): boolean {
  return contents(pdf).some((content) => textDigits(content).includes(chave));
}
