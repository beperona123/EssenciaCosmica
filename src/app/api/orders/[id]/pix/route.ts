import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/apiHandler';
import { requireAuth } from '@/lib/authGuard';
import { withUserMessages } from '@/lib/errors';
import { getClientIp } from '@/lib/getClientIp';
import { withIdempotency } from '@/lib/idempotency';
import { enforceOrderRateLimit } from '@/services/orders/orderRateLimit';
import { PixChargeService } from '@/services/payments/pix-charge.service';

// Primeira chamada cria a cobrança (201), chamadas seguintes retornam a mesma cobrança (200) até o prazo; externalId = order.id
export const POST = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  const { userId } = await requireAuth(req);
  await enforceOrderRateLimit('pix', userId, getClientIp(req));
  const { id } = await context!.params;

  return withIdempotency(req, userId, 'POST /api/orders/[id]/pix', { orderId: id }, async () => {
    // Mensagens da vitrine nunca expõem o nome do provedor de pagamento
    const { charge, created } = await withUserMessages(PixChargeService.getOrCreate(userId, id), {
      EXTERNAL_SERVICE_ERROR: 'Não foi possível gerar o Pix agora. Tente novamente em instantes.',
    });

    return NextResponse.json(
      { data: charge },
      { status: created ? 201 : 200, headers: { 'Cache-Control': 'private, no-store' } },
    );
  });
});
