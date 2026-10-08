import React from 'react';
import { OrderStatus, ORDER_STATUS_LABELS } from '../schemas/orders.schema';
import { ORDER_LIFECYCLE_STATUSES } from '@/lib/constants/order-status';
import { Typography } from '@/reusable/ui/typography';
import { cn } from '@/lib/utils';
import { CreditCard, CheckCircle, Package, Truck, PackageCheck, XCircle, RefreshCcw } from 'lucide-react';

interface OrderTimelineProps {
  status: OrderStatus;
  timelineDates?: Record<string, string>;
  /** The order that replaced this one — only meaningful when `status === 'REPLACED'`. */
  replacedByOrderId?: string | null;
  /** Shows/handles the "ver pedido #<n>" link when both this and `replacedByOrderId` are set. */
  onViewReplacement?: () => void;
}

const ICONS_BY_STATUS: Record<string, typeof CreditCard> = {
  AWAITING_PAYMENT: CreditCard,
  PAYMENT_APPROVED: CheckCircle,
  SEPARATING: Package,
  SHIPPED: Truck,
  DELIVERED: PackageCheck,
};

const steps = ORDER_LIFECYCLE_STATUSES.map((status) => ({
  status,
  label: ORDER_STATUS_LABELS[status],
  icon: ICONS_BY_STATUS[status],
}));

export function OrderTimeline({ status, timelineDates, replacedByOrderId, onViewReplacement }: OrderTimelineProps) {
  if (status === 'CANCELLED') {
    return (
      <div className="w-full py-6 flex items-center justify-center gap-4 text-error-on-surface bg-error-container rounded-xl border border-error">
        <XCircle className="w-12 h-12" />
        <div className="flex flex-col">
          <Typography variant="h3">Pedido cancelado</Typography>
        </div>
      </div>
    );
  }

  if (status === 'REPLACED') {
    return (
      <div className="w-full py-6 flex items-center justify-center gap-4 text-error-on-surface bg-error-container rounded-xl border border-error">
        <RefreshCcw className="w-12 h-12" />
        <div className="flex flex-col">
          <Typography variant="h3">
            Pedido substituído
            {replacedByOrderId && (
              <>
                {' — '}
                <button
                  type="button"
                  onClick={onViewReplacement}
                  className="underline hover:opacity-80"
                >
                  {`ver pedido #${replacedByOrderId}`}
                </button>
              </>
            )}
          </Typography>
        </div>
      </div>
    );
  }

  const currentStepIndex = steps.findIndex((s) => s.status === status);
  const safeIndex = currentStepIndex === -1 ? 0 : currentStepIndex;

  return (
    <div className="w-full py-6 flex items-start justify-between">
      {steps.map((step, index) => {
        const isCompleted = index <= safeIndex;
        const Icon = step.icon;

        return (
          <React.Fragment key={step.status}>
            {/* Step Container (Icon + Texts) */}
            <div className="flex flex-col items-center w-28 shrink-0 z-10 gap-2">
              <Icon
                className={cn(
                  "w-16 h-16 transition-colors duration-300",
                  isCompleted ? "text-secondary" : "text-black"
                )}
              />
              <Typography variant="body" className="text-center text-xs font-medium">
                {step.label}
              </Typography>
              {isCompleted && timelineDates?.[step.status] && (
                <Typography variant="body" className="text-[10px] text-black/60 text-center">
                  {timelineDates[step.status]}
                </Typography>
              )}
            </div>

            {/* Line Container */}
            {index < steps.length - 1 && (
              <div className="flex-1 h-1 bg-black mt-8 mx-2 rounded-full overflow-hidden relative">
                <div
                  className="absolute top-0 left-0 h-full bg-secondary transition-all duration-500"
                  style={{
                    width: safeIndex > index ? '100%' : safeIndex === index ? '50%' : '0%'
                  }}
                />
              </div>
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
}
