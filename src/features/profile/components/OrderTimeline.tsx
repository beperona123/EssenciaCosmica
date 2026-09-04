import React from 'react';
import { OrderStatus, ORDER_STATUS_DISPLAY_LABELS, ORDER_STATUSES } from '../schemas/orders.schema';
import { Typography } from '@/reusable/ui/typography';
import { cn } from '@/lib/utils';
import { CreditCard, CheckCircle, Package, Truck, PackageCheck } from 'lucide-react';

interface OrderTimelineProps {
  status: OrderStatus;
  timelineDates?: Record<string, string>;
}

const ICONS_BY_STATUS: Record<OrderStatus, typeof CreditCard> = {
  AWAITING_PAYMENT: CreditCard,
  PAYMENT_APPROVED: CheckCircle,
  PRODUCING: Package,
  SHIPPED: Truck,
  DELIVERED: PackageCheck,
};

const steps = ORDER_STATUSES.map((status) => ({
  status,
  label: ORDER_STATUS_DISPLAY_LABELS[status],
  icon: ICONS_BY_STATUS[status],
}));

export function OrderTimeline({ status, timelineDates }: OrderTimelineProps) {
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
