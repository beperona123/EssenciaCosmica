import React from 'react';
import { OrderData } from '../schemas/orders.schema';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { OrderTimeline } from './OrderTimeline';
import { ChevronLeft } from 'lucide-react';
import { cn } from '@/lib/utils';

interface OrderDetailsSectionProps {
  order: OrderData;
  onBack: () => void;
}

export function OrderDetailsSection({ order, onBack }: OrderDetailsSectionProps) {
  const getStatusColor = (status: string) => {
    if (status === 'Cancelado') return 'text-red-500';
    return 'text-green-600';
  };

  return (
    <div className="w-full flex flex-col gap-8 animate-in fade-in zoom-in-95 duration-300">
      <div className="flex items-center gap-4">
        <Button variant="outline" size="icon" onClick={onBack} className="rounded-full">
          <ChevronLeft className="w-5 h-5" />
        </Button>
        <div>
          <Typography variant="h2">
            Pedido {order.id}
          </Typography>
          <Typography variant="body" className={cn(getStatusColor(order.status))}>
            {order.status}
          </Typography>
        </div>
      </div>

      {order.status === 'Pedido Enviado' && order.shippingCode && (
        <div className="w-full text-center">
          <Typography variant="body" className="text-sm">
            Código de rastreio: <span className="font-bold">{order.shippingCode}</span>
          </Typography>
        </div>
      )}

      <OrderTimeline status={order.status} timelineDates={order.timelineDates} />

      <div>
        <Typography variant="h3" className="font-body mb-4">Produtos</Typography>
        <div className="flex flex-col gap-4 border border-outline/20 rounded-lg p-4 bg-black/5">
          {order.products.map((product) => (
            <div key={product.productId} className="flex items-center justify-between py-2 border-b border-outline/10 last:border-0">
              <div className="flex items-center gap-4">
                {product.image ? (
                  <img src={product.image} alt={product.name} className="w-16 h-16 object-cover rounded-md bg-black/10" />
                ) : (
                  <div className="w-16 h-16 rounded-md bg-black/10 flex items-center justify-center">
                    <Typography variant="body" className="text-xs text-black/40">Sem foto</Typography>
                  </div>
                )}
                <div>
                  <Typography variant="body" className="text-xs text-black/60">{product.category}</Typography>
                  <Typography variant="body" className="font-medium">{product.name}</Typography>
                </div>
              </div>
              <div className="flex items-center gap-8">
                <Typography variant="body" className="text-sm">
                  {product.quantity}x
                </Typography>
                <Typography variant="body" className="font-bold w-24 text-right">
                  R$ {(product.unitPrice * product.quantity).toFixed(2).replace('.', ',')}
                </Typography>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="flex flex-col md:flex-row gap-8 items-stretch">
        <div className="flex-1 flex flex-col">
          <Typography variant="h3" className="font-body mb-4">Endereço de Entrega</Typography>
          <div className="p-4 border border-outline/20 rounded-lg bg-black/5 flex-1">
            <Typography variant="body" className="text-sm">
              {order.address.street}, {order.address.number}
            </Typography>
            <Typography variant="body" className="text-sm">
              {order.address.neighborhood} - {order.address.city}, {order.address.state}
            </Typography>
            <Typography variant="body" className="text-sm">
              CEP: {order.address.zipCode}
            </Typography>
          </div>
        </div>

        <div className="flex-1 flex flex-col">
          <Typography variant="h3" className="font-body mb-4">Resumo do Pedido</Typography>
          <div className="p-4 border border-outline/20 rounded-lg bg-black/5 flex flex-col gap-2 flex-1">
            <div className="flex justify-between">
              <Typography variant="body" className="text-sm">Subtotal</Typography>
              <Typography variant="body" className="text-sm">R$ {order.subtotal.toFixed(2).replace('.', ',')}</Typography>
            </div>
            <div className="flex justify-between">
              <Typography variant="body" className="text-sm">Frete</Typography>
              <Typography variant="body" className="text-sm">R$ {order.shippingValue.toFixed(2).replace('.', ',')}</Typography>
            </div>
            {order.promotionDiscount > 0 && (
              <div className="flex justify-between text-green-600">
                <Typography variant="body" className="text-sm">Desconto Promocional</Typography>
                <Typography variant="body" className="text-sm">- R$ {order.promotionDiscount.toFixed(2).replace('.', ',')}</Typography>
              </div>
            )}
            {order.couponDiscount > 0 && (
              <div className="flex justify-between text-green-600">
                <Typography variant="body" className="text-sm">Cupom de Desconto</Typography>
                <Typography variant="body" className="text-sm">- R$ {order.couponDiscount.toFixed(2).replace('.', ',')}</Typography>
              </div>
            )}
            <div className="pt-2 mt-2 border-t border-outline/20 flex justify-between">
              <Typography variant="body" className="font-bold">Total</Typography>
              <div className="flex flex-col items-end">
                <Typography variant="body" className="font-bold">R$ {order.total.toFixed(2).replace('.', ',')}</Typography>
                <Typography variant="label">
                  Pago via PIX
                </Typography>
              </div>

            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
