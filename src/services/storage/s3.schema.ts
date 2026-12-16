import { z } from 'zod';

// Usa ArrayBuffer.isView em vez de instanceof Uint8Array porque Buffer criado em outro realm (ex.: jsdom) falha no instanceof
export const objectBodySchema = z.custom<Uint8Array>((value) => ArrayBuffer.isView(value), 'corpo do objeto ausente');

export const signedUrlSchema = z.url();
