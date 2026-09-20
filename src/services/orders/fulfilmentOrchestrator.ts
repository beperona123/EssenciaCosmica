import { ShippingQuoteService } from '@/services/shipping/shipping-quote.service';
import { ShipmentService } from '@/services/shipping/shipment.service';
import { FiscalService } from '@/services/fiscal/fiscal.service';
import { AdminTaskService } from '@/services/admin/admin-task.service';
import type { AdminTaskType } from '@/services/admin/admin-task.service';

/**
 * Best-effort fulfilment pipeline run once an order is `PAYMENT_APPROVED` —
 * see design D4. Each step is isolated: a throw is logged and raises an
 * `AdminTask`, but never stops the remaining steps and never escapes to the
 * caller (the payment-confirmation webhook's 200, order recreation, and the
 * manual "reprocessar" action all depend on this).
 */
export class FulfilmentOrchestrator {
  private static async step(taskType: AdminTaskType, orderId: string, title: string, fn: () => Promise<unknown>): Promise<void> {
    try {
      await fn();
    } catch (err) {
      console.error(`[FulfilmentOrchestrator] ${title} (order ${orderId}):`, err);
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
    await this.step('NFE_EMISSION_FAILED', orderId, 'Falha ao emitir NF-e após aprovação de pagamento', () =>
      FiscalService.emitForOrder(orderId),
    );
  }
}
