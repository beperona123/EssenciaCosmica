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
    // Below md the five stages stack (icon beside its text, connector running down);
    // from md they sit in a row. A fixed stage width on a phone is what overflowed.
    <div data-testid="order-timeline" className="w-full py-6 flex flex-col md:flex-row md:items-start md:justify-between">
      {steps.map((step, index) => {
        const isCompleted = index <= safeIndex;
        const Icon = step.icon;
        const fill = safeIndex > index ? '100%' : safeIndex === index ? '50%' : '0%';

        return (
          <React.Fragment key={step.status}>
            {/* Step Container (Icon + Texts) */}
            <div data-testid="order-timeline-step" className="flex flex-row items-center gap-4 z-10 md:flex-col md:w-28 md:shrink-0 md:gap-2">
              <Icon
                className={cn(
                  "w-10 h-10 shrink-0 md:w-16 md:h-16 transition-colors duration-300",
                  isCompleted ? "text-secondary" : "text-black"
                )}
              />
              <div className="flex flex-col md:items-center">
                <Typography variant="body" className="text-sm md:text-center md:text-xs font-medium">
                  {step.label}
                </Typography>
                {isCompleted && timelineDates?.[step.status] && (
                  <Typography variant="body" className="text-[10px] text-black/60 md:text-center">
                    {timelineDates[step.status]}
                  </Typography>
                )}
              </div>
            </div>

            {/* Line Container: vertical under the icon column below md, horizontal from md */}
            {index < steps.length - 1 && (
              <div
                data-testid="order-timeline-connector"
                className="w-1 h-8 ml-[18px] my-1 bg-black rounded-full overflow-hidden relative md:flex-1 md:w-auto md:h-1 md:mt-8 md:mb-0 md:mx-2"
              >
                <div
                  className="absolute top-0 left-0 w-full h-[var(--fill)] md:h-full md:w-[var(--fill)] bg-secondary transition-all duration-500"
                  style={{ '--fill': fill } as React.CSSProperties}
                />
              </div>
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
}
