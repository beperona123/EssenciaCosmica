import { ShippingQuoteService } from '@/services/shipping/shipping-quote.service';
import { ShipmentService } from '@/services/shipping/shipment.service';
import { AdminTaskService } from '@/services/admin/admin-task.service';
import type { AdminTaskType } from '@/services/admin/admin-task.service';
import { logError } from '@/lib/log';

/**
 * Pipeline best-effort executado quando o pedido entra em `PAYMENT_APPROVED`.
 * Cada etapa é isolada: falhas registram log e abrem `AdminTask`, sem interromper as demais nem propagar erro ao caller.
 * A NF-e não é emitida aqui, mas solicitada na entrada em `SEPARATING`.
 */
export class FulfilmentOrchestrator {
  private static async step(taskType: AdminTaskType, orderId: string, title: string, fn: () => Promise<unknown>): Promise<void> {
    try {
      await fn();
    } catch (err) {
      logError('FulfilmentOrchestrator', `${title} (order ${orderId})`, err);
      await AdminTaskService.raise(taskType, {
        orderId,
        title,
        detail: err instanceof Error ? err.message : undefined,
      }).catch(() => {});
    }
  }

  static async onPaymentApproved(orderId: string): Promise<void> {
    await this.step('SHIPMENT_QUOTE_FAILED', orderId, 'Falha ao revalidar cotação de frete', () =>
      ShippingQuoteService.relock(orderId),
    );
    await this.step('SHIPMENT_EXCEPTION', orderId, 'Falha ao criar rascunho de envio', () =>
      ShipmentService.createDraft(orderId),
    );
  }
}
