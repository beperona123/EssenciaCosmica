import React from 'react';
import { OrderStatus } from '../schemas/orders.schema';
import { Typography } from '@/reusable/ui/typography';
import { cn } from '@/lib/utils';
import { CreditCard, CheckCircle, Truck, Package, XCircle } from 'lucide-react';

interface OrderTimelineProps {
  status: OrderStatus;
  timelineDates?: Record<string, string>;
}

const steps = [
  { label: 'Aguardando Pagamento', icon: CreditCard },
  { label: 'Pagamento Confirmado', icon: CheckCircle },
  { label: 'Pedido Enviado', icon: Truck },
  { label: 'Pedido Entregue', icon: Package },
];

export function OrderTimeline({ status, timelineDates }: OrderTimelineProps) {
  if (status === 'Cancelado') {
    return (
      <div className="flex flex-col items-center justify-center py-6">
        <XCircle className="w-8 h-8 text-red-600 mb-2" data-testid="timeline-cancel" />
        <Typography variant="body" className="text-red-600 font-bold">
          Cancelado
        </Typography>
        {timelineDates?.['Cancelado'] && (
          <Typography variant="body" className="text-sm text-red-600/80">
            {timelineDates['Cancelado']}
          </Typography>
        )}
      </div>
    );
  }

  const currentStepIndex = steps.findIndex((s) => s.label === status);
  const safeIndex = currentStepIndex === -1 ? 0 : currentStepIndex;

  return (
    <div className="w-full py-6 flex items-start justify-between">
      {steps.map((step, index) => {
        const isCompleted = index <= safeIndex;
        const isCurrent = index === safeIndex;
        const Icon = step.icon;

        return (
          <React.Fragment key={step.label}>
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
              {isCompleted && timelineDates?.[step.label] && (
                <Typography variant="body" className="text-[10px] text-black/60 text-center">
                  {timelineDates[step.label]}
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
