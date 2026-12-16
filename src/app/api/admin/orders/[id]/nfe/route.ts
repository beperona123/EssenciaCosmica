import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiHandler } from '@/lib/apiHandler';
import { requireAdmin } from '@/lib/adminGuard';
import { ValidationError, withUserMessages } from '@/lib/errors';
import { FiscalService } from '@/services/fiscal/fiscal.service';

// Mensagens para o admin nomeiam o provedor sem expor resposta bruta ou nomes de variáveis de ambiente
const NFE_ADMIN_MESSAGES = {
  EXTERNAL_SERVICE_ERROR: 'A Dados Jah não respondeu. Tente novamente.',
  NFE_EMISSION_PENDING:
    'A nota está em confirmação com a SEFAZ. O status atualiza sozinho em alguns minutos; não emita de novo.',
  INFRASTRUCTURE_ERROR:
    'A emissão de NF-e não está totalmente configurada. Revise as configurações fiscais da loja e as credenciais da Dados Jah no servidor.',
};

const cancelSchema = z.object({
  justificativa: z
    .string()
    .min(15, 'Justificativa deve ter ao menos 15 caracteres')
    .max(255, 'Justificativa deve ter no máximo 255 caracteres'),
});

// Reemite NF-e substituindo o registro anterior; recusa com 409 se já houver uma AUTHORIZED
export const POST = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  await requireAdmin(req);
  const { id } = await context!.params;

  const fiscalDocument = await withUserMessages(FiscalService.emitForOrder(id), NFE_ADMIN_MESSAGES);
  return NextResponse.json({ data: fiscalDocument }, { status: 200 });
});

export const DELETE = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  await requireAdmin(req);
  const { id } = await context!.params;

  const body = await req.json();
  const parsed = cancelSchema.safeParse(body);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Justificativa inválida');

  const fiscalDocument = await withUserMessages(
    FiscalService.cancelForOrder(id, parsed.data.justificativa),
    NFE_ADMIN_MESSAGES,
  );
  return NextResponse.json({ data: fiscalDocument }, { status: 200 });
});
