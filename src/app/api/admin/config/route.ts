import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiHandler } from '@/lib/apiHandler';
import { requireAdmin } from '@/lib/adminGuard';
import { ValidationError } from '@/lib/errors';
import { getStored as getStoredStoreConfig, update as updateStoreConfig } from '@/services/config/store-config.service';
import { invalidateCacheTag, CACHE_TAGS } from '@/lib/cache/tags';

const CEP_REGEX = /^\d{8}$/;
const CNPJ_REGEX = /^\d{14}$|^\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}$/;
const UF_REGEX = /^[A-Z]{2}$/;
const SERVICE_IDS_REGEX = /^\d+(,\d+)*$/;
const REGIME_TRIBUTARIO_VALUES = [1, 2, 3, 4];

// .partial() permite PATCH parcial validando cada campo enviado; .strict() devolve 400 para chaves desconhecidas ou removidas
const configPatchSchema = z
  .object({
    cnpj: z.string().regex(CNPJ_REGEX, 'CNPJ inválido'),
    razaoSocial: z.string().min(1, 'Razão social é obrigatória'),
    nomeFantasia: z.string().nullable(),
    inscricaoEstadual: z.string(),
    regimeTributario: z
      .number()
      .int()
      .refine((v) => REGIME_TRIBUTARIO_VALUES.includes(v), 'Regime tributário inválido (1-4)'),
    logradouro: z.string(),
    numero: z.string(),
    complemento: z.string().nullable(),
    bairro: z.string(),
    municipio: z.string(),
    municipioIbge: z.string().nullable(),
    cep: z.string().regex(CEP_REGEX, 'CEP inválido (8 dígitos)'),
    uf: z.string().regex(UF_REGEX, 'UF inválida (2 letras)'),
    nfeSerie: z.number().int().positive(),
    superFreteFromCep: z.string().regex(CEP_REGEX, 'CEP inválido (8 dígitos)'),
    superFretePlatformName: z.string(),
    superFreteContactEmail: z.string().email('E-mail inválido'),
    defaultServiceIds: z.string().regex(SERVICE_IDS_REGEX, 'Lista de serviços inválida (ex: "1,2,17")'),
    insuranceDefaultEnabled: z.boolean(),
    adminNotificationEmail: z.string().email('E-mail inválido').nullable(),
    whatsappUrl: z.string().url('URL inválida').nullable(),
    instagramUrl: z.string().url('URL inválida').nullable(),
    tiktokUrl: z.string().url('URL inválida').nullable(),
    contactEmail: z.string().email('E-mail inválido').nullable(),
    packingFillFactor: z.number().min(1, 'Fator de ocupação deve ser maior ou igual a 1'),
    packingMaxBoxes: z.number().int().min(1, 'Máximo de caixas deve ser maior ou igual a 1'),
    walletLowBalanceThreshold: z.number().nonnegative().nullable(),
    concurrentLabelCap: z.number().int().min(1, 'Limite de etiquetas simultâneas deve ser maior ou igual a 1'),
  })
  .partial()
  .strict();

export const GET = apiHandler(async (req: NextRequest) => {
  await requireAdmin(req);
  // Retorna apenas valores persistidos sem fallback de env para o formulário não gravar variáveis de ambiente por acidente
  const config = await getStoredStoreConfig();
  return NextResponse.json({ data: config }, { status: 200 });
});

export const PATCH = apiHandler(async (req: NextRequest) => {
  await requireAdmin(req);

  const body = await req.json();
  const parsed = configPatchSchema.safeParse(body);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');

  const updated = await updateStoreConfig(parsed.data);
  // Invalida o cache de store-config para refletir imediatamente no rodapé e demais leituras públicas
  invalidateCacheTag(CACHE_TAGS.STORE_CONFIG);
  return NextResponse.json({ data: updated }, { status: 200 });
});
