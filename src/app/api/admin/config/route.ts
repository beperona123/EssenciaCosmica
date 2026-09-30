import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { apiHandler } from '@/lib/apiHandler';
import { requireAdmin } from '@/lib/adminGuard';
import { ValidationError } from '@/lib/errors';
import { getStored as getStoredStoreConfig, update as updateStoreConfig } from '@/services/config/store-config.service';

const CEP_REGEX = /^\d{8}$/;
const CNPJ_REGEX = /^\d{14}$|^\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}$/;
const UF_REGEX = /^[A-Z]{2}$/;
const SERVICE_IDS_REGEX = /^\d+(,\d+)*$/;
const REGIME_TRIBUTARIO_VALUES = [1, 2, 3, 4];

// All fields optional (`.partial()`): PATCH applies a partial update, but
// every field present in the body is still validated (see store-config spec,
// "Invalid value is rejected"). `.strict()`: an unknown key — e.g. a stale client
// still sending the removed nfeAmbiente/superFreteEnvironment selectors — is a 400,
// not a silent drop (environment-tiers D4).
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
  // Stored values only — never an env fallback, so the admin form can't persist one by accident.
  const config = await getStoredStoreConfig();
  return NextResponse.json({ data: config }, { status: 200 });
});

export const PATCH = apiHandler(async (req: NextRequest) => {
  await requireAdmin(req);

  const body = await req.json();
  const parsed = configPatchSchema.safeParse(body);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');

  const updated = await updateStoreConfig(parsed.data);
  // The root layout (and every public page under it, including the Footer's
  // legal/social content) is ISR-cached (see src/app/layout.tsx's `revalidate`).
  // Force an immediate on-demand revalidation so an admin's change is visible
  // on the very next page load instead of waiting out the time-based window.
  revalidatePath('/', 'layout');
  return NextResponse.json({ data: updated }, { status: 200 });
});
