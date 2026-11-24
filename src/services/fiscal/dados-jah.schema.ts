import { z } from 'zod';

/**
 * The response contract Dados Jah's `data` payloads must satisfy — shared by
 * the real client and `MOCK_DADOSJAH` (`environment-tiers` D5). Only the
 * fields this codebase reads are required; everything else passes through.
 */
export const dadosJahLoginSchema = z.looseObject({
  accessToken: z.string().min(1),
  expiresAt: z.string().min(1),
});

export const dadosJahNfeConsultResultSchema = z.looseObject({
  idExternal: z.string().min(1),
  idDfe: z.string().nullish(),
  dhEmi: z.string().nullish(),
  tpAmb: z.string().nullish(),
  nNF: z.string().nullish(),
  serie: z.string().nullish(),
  chDfe: z.string().nullish(),
  vNF: z.string().nullish(),
  cStat: z.string().nullish(),
  xMotivo: z.string().nullish(),
  nProt: z.string().nullish(),
  dhRecbto: z.string().nullish(),
  situation: z.string().nullish(),
  situationDfe: z.string().nullish(),
  xml: z.string().nullish(),
  pdf: z.string().nullish(),
  xmlLink: z.string().nullish(),
});

export const dadosJahEmitResultSchema = z
  .looseObject({
    idBatch: z.string().min(1).optional(),
    NFe: z.array(dadosJahNfeConsultResultSchema).min(1).optional(),
  })
  .refine((data) => Boolean(data.idBatch) || (Array.isArray(data.NFe) && data.NFe.length > 0), {
    message: 'Resposta de emissão da Dados Jah sem idBatch ou NFe.',
  });

export const dadosJahConsultResponseSchema = z.looseObject({
  NFe: z.array(dadosJahNfeConsultResultSchema),
});

export const dadosJahCancelResultSchema = z.looseObject({
  ok: z.boolean().optional(),
});

export type DadosJahEmitResult = z.infer<typeof dadosJahEmitResultSchema>;
export type DadosJahNfeConsultResult = z.infer<typeof dadosJahNfeConsultResultSchema>;
export type DadosJahConsultResponse = z.infer<typeof dadosJahConsultResponseSchema>;
export type DadosJahCancelResult = z.infer<typeof dadosJahCancelResultSchema>;
