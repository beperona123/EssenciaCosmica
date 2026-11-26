import React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { PAID_ORDER_STATUSES } from '@/lib/constants/order-status';
import { OrderData, ORDER_STATUS_LABELS, ORDER_STATUS_TEXT_COLOR, formatOrderDate } from '../schemas/orders.schema';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { OrderTimeline } from './OrderTimeline';
import { NewTabLink } from '@/reusable/ui/NewTabLink';
import { ChevronLeft } from 'lucide-react';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/reusable/ui/table";

interface OrderDetailsSectionProps {
  order: OrderData;
  /** Where the back arrow leads: the orders list, at the page the buyer came from. */
  backHref?: string;
  /** Shows the order that replaced this one, when `order.status === 'REPLACED'`. */
  onViewReplacement?: () => void;
  /** The order's payment state (inline Pix, confirmed, cancelled), shown under the header. */
  payment?: React.ReactNode;
}

export function OrderDetailsSection({ order, backHref = '/perfil/pedidos', onViewReplacement, payment }: OrderDetailsSectionProps) {
  const isPaid = PAID_ORDER_STATUSES.includes(order.status);
  // The nota fiscal reaches the buyer with the shipment (nfe-at-dispatch).
  const hasShipped = order.status === 'SHIPPED' || order.status === 'DELIVERED';
  return (
    <div className="w-full flex flex-col gap-8 animate-in fade-in zoom-in-95 duration-300">
      <div className="flex items-center gap-4">
        <Button asChild variant="outline" size="icon" className="rounded-full">
          <Link href={backHref} aria-label="Voltar para meus pedidos">
            <ChevronLeft className="w-5 h-5" aria-hidden="true" />
          </Link>
        </Button>
        <div className="flex flex-col">
          <Typography variant="label" className="opacity-70 mb-1">
            Data do pedido: {formatOrderDate(order.date)}
          </Typography>
          <Typography as="h2" variant="h2">
            Pedido {order.id}
          </Typography>
          <Typography variant="body" className={ORDER_STATUS_TEXT_COLOR[order.status]}>
            {ORDER_STATUS_LABELS[order.status]}
          </Typography>
        </div>
      </div>

      {payment}

      {order.shippingCode && (
        <div className="w-full text-center">
          <Typography variant="body" className="text-sm">
            Rastreamento: <span className="font-bold">{order.shippingCode}</span>
            {order.trackingUrl && (
              <>
                {' — '}
                <NewTabLink href={order.trackingUrl} className="underline">
                  Rastrear pedido
                </NewTabLink>
              </>
            )}
          </Typography>
        </div>
      )}

      {isPaid && !hasShipped && (
        <div className="w-full text-center">
          <Typography variant="body" className="text-sm">
            A nota fiscal será enviada junto com o envio do pedido.
          </Typography>
        </div>
      )}
      {hasShipped && order.danfeUrl && (
        <div className="w-full text-center">
          <Typography variant="body" className="text-sm">
            <NewTabLink href={order.danfeUrl} className="underline">
              Ver nota fiscal
            </NewTabLink>
          </Typography>
        </div>
      )}

      <OrderTimeline
        status={order.status}
        timelineDates={order.timelineDates}
        replacedByOrderId={order.replacedByOrderId}
        onViewReplacement={onViewReplacement}
      />

      <div className="border border-outline rounded-[var(--radius)] p-6 overflow-auto flex flex-col gap-4 bg-surface">
        <Typography variant="h3">Itens</Typography>
        <ul aria-label="Itens do pedido" className="flex flex-col md:hidden">
          {order.products.map((product) => (
            <li key={product.productId} className="flex flex-col gap-3 py-4 border-b border-outline last:border-b-0">
              <div className="flex gap-4 items-center">
                <div className="relative w-20 h-20 rounded-md overflow-hidden flex-shrink-0">
                  {product.image ? (
                    <Image src={product.image} alt={product.name} fill className="object-cover rounded-md bg-black/10" unoptimized />
                  ) : (
                    <div className="w-full h-full rounded-md bg-black/10 flex items-center justify-center">
                      <Typography variant="body" color="light-bg" className="text-xs">Sem foto</Typography>
                    </div>
                  )}
                </div>
                <div className="flex flex-col gap-1 min-w-0">
                  <Typography variant="label" className="opacity-80">
                    {product.category}
                  </Typography>
                  <Typography variant="body" className="font-medium">
                    {product.name}
                  </Typography>
                </div>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <Typography variant="label" className="opacity-70">Valor por unidade</Typography>
                <Typography variant="body" className="opacity-70 whitespace-nowrap">
                  R$ {product.unitPrice.toFixed(2).replace('.', ',')}
                </Typography>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <Typography variant="label" className="opacity-70">Quantidade</Typography>
                <Typography variant="body">{product.quantity}x</Typography>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <Typography variant="label" className="font-bold">Subtotal do produto</Typography>
                <Typography variant="body" className="font-bold whitespace-nowrap">
                  R$ {(product.unitPrice * product.quantity).toFixed(2).replace('.', ',')}
                </Typography>
              </div>
            </li>
          ))}
        </ul>
        <div className="hidden md:block">
          <Table>
            <TableHeader className="[&_tr]:border-outline/20 opacity-70">
              <TableRow className="hover:bg-transparent">
                <TableHead>
                  <Typography variant="label" className="font-bold text-black">Produto</Typography>
                </TableHead>
                <TableHead>
                  <Typography variant="label" className="font-bold text-black">Valor por unidade</Typography>
                </TableHead>
                <TableHead>
                  <Typography variant="label" className="font-bold text-black">Quantidade</Typography>
                </TableHead>
                <TableHead className="text-right">
                  <Typography variant="label" className="font-bold text-black">Subtotal do produto</Typography>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {order.products.map((product) => (
                <TableRow key={product.productId} className="border-b border-outline hover:bg-transparent">
                  <TableCell className="py-4 align-bottom">
                    <div className="flex gap-4 items-center flex-1">
                      <div className="relative w-24 h-24 lg:w-32 lg:h-32 rounded-md overflow-hidden flex-shrink-0">
                        {product.image ? (
                          <Image src={product.image} alt={product.name} fill className="object-cover rounded-md bg-black/10" unoptimized />
                        ) : (
                          <div className="w-full h-full rounded-md bg-black/10 flex items-center justify-center">
                            <Typography variant="body" color="light-bg" className="text-xs">Sem foto</Typography>
                          </div>
                        )}
                      </div>
                      <div className="flex flex-col gap-1 justify-center">
                        <Typography variant="label" className="opacity-80">
                          {product.category}
                        </Typography>
                        <Typography variant="body" className="font-medium">
                          {product.name}
                        </Typography>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="py-4 align-bottom">
                    <Typography variant="body" className="opacity-70">
                      R$ {product.unitPrice.toFixed(2).replace('.', ',')}
                    </Typography>
                  </TableCell>
                  <TableCell className="py-4 align-bottom">
                    <Typography variant="body" >{product.quantity}x</Typography>
                  </TableCell>
                  <TableCell className="py-4 align-bottom text-right">
                    <Typography variant="body" className="font-bold">
                      R$ {(product.unitPrice * product.quantity).toFixed(2).replace('.', ',')}
                    </Typography>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>

      <div className="flex flex-col md:flex-row gap-6">
        {order.address && (
          <div className="flex-1 flex flex-col border border-outline rounded-[var(--radius)] p-6 gap-4 bg-surface">
            <Typography variant="h3">Endereço de Entrega</Typography>
            <div className="flex flex-col gap-1 flex-1">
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
        )}

        <div className="flex-1 flex flex-col border border-outline rounded-[var(--radius)] p-6 gap-4">
          <Typography variant="h3">Resumo do Pedido</Typography>
          <div className="flex flex-col gap-2 flex-1">
            <div className="flex justify-between">
              <Typography variant="body" className="text-sm">Subtotal</Typography>
              <Typography variant="body" className="text-sm">R$ {order.subtotal.toFixed(2).replace('.', ',')}</Typography>
            </div>
            <div className="flex justify-between">
              <Typography variant="body" className="text-sm">Frete</Typography>
              <Typography variant="body" className="text-sm">R$ {order.shippingValue.toFixed(2).replace('.', ',')}</Typography>
            </div>
            {order.promotions.map((promo) => (
              <div key={promo.id} className="flex justify-between text-success-on-surface">
                <Typography variant="body" className="text-sm">
                  {promo.code ? `Cupom ${promo.name}` : `Desconto ${promo.name}`}
                </Typography>
                <Typography variant="body" className="text-sm">- R$ {promo.appliedAmount.toFixed(2).replace('.', ',')}</Typography>
              </div>
            ))}
            <div className="pt-2 mt-2 border-t border-outline/20 flex justify-between">
              <Typography variant="body" className="font-bold">Total</Typography>
              <div className="flex flex-col items-end">
                <Typography variant="body" className="font-bold">R$ {order.total.toFixed(2).replace('.', ',')}</Typography>
                {isPaid && (
                  <Typography variant="label">
                    Pago via PIX
                  </Typography>
                )}
              </div>

            </div>
            
            {order.status === 'CANCELLED' && order.cancellationReason && (
              <div className="pt-4 mt-2 border-t border-outline/20 flex flex-col">
                <Typography variant="body" className="font-bold text-error-on-surface mb-1">Razão do Cancelamento</Typography>
                <Typography variant="body" className="text-sm opacity-80">{order.cancellationReason}</Typography>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
