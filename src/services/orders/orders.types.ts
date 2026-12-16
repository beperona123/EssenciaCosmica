import type { AppliedPromotion, RejectedCoupon } from '@/services/promotions/promotions.types';
import type { QuoteForCartResult, ShippingQuoteOption } from '@/services/shipping/shipping-quote.service';
import type { OrderStatus } from '@/lib/constants/order-status';
import type { DiscountType } from '@/lib/constants/promotion';

export interface CartLineInput {
  readonly productId: string;
  readonly quantity: number;
}

// Frete é sempre cotado no servidor a partir de toCep/toState; shippingServiceId omitido escolhe a primeira opção
export interface PriceCartInput {
  readonly lines: readonly CartLineInput[];
  readonly couponCodes: readonly string[];
  readonly userId: string | null;
  readonly toCep: string;
  readonly toState: string;
  readonly shippingServiceId?: number;
}

export interface PricedLine {
  readonly productId: string;
  readonly batchId: string;
  readonly quantity: number;
  readonly unitPrice: number;
}

export interface PriceCartResult {
  readonly lines: readonly PricedLine[];
  readonly subtotal: number;
  readonly shipping: number;
  // ID do serviço efetivamente precificado (shippingServiceId escolhido ou primeira opção)
  readonly shippingServiceId: number;
  readonly shippingOptions: readonly ShippingQuoteOption[];
  readonly shippingEstimated: boolean;
  readonly applied: readonly AppliedPromotion[];
  readonly rejected: readonly RejectedCoupon[];
  readonly discount: number;
  readonly total: number;
  // Cotação bruta da transportadora reusada em createOrder para travar o frete sem nova chamada; nunca serializar ao cliente
  readonly shippingQuote: QuoteForCartResult;
}

export interface CreatedOrder {
  readonly id: string;
  readonly status: string;
}

export interface OwnedAddress {
  readonly id: string;
  readonly cep: string;
  readonly street: string;
  readonly number: string;
  readonly complement: string | null;
  readonly district: string;
  readonly city: string;
  readonly state: string;
  readonly ibge?: string | null;
}

export interface CreateOrderInput {
  readonly lines: readonly CartLineInput[];
  readonly couponCodes: readonly string[];
  readonly address: OwnedAddress;
  readonly shippingServiceId?: number;
  // Total confirmado pelo comprador; createOrder aborta com PriceChangedError se o total do servidor divergir
  readonly expectedTotal: number;
  // Obrigatório apenas quando o usuário ainda não tem CPF salvo
  readonly cpf?: string;
}

export interface CustomerOrderItem {
  readonly productId: string;
  readonly productName: string | null;
  readonly productCategory: string | null;
  readonly quantity: number;
  readonly price: number;
}

export interface CustomerOrderPromotion {
  readonly id: string;
  readonly name: string;
  readonly code: string | null;
  readonly discountType: DiscountType;
  readonly value: number;
  readonly appliedAmount: number;
}

export interface CustomerShippingAddress {
  readonly cep: string;
  readonly street: string;
  readonly number: string;
  readonly complement: string | null;
  readonly district: string;
  readonly city: string;
  readonly state: string;
}

export interface CustomerStatusHistoryEntry {
  readonly status: OrderStatus;
  readonly createdAt: Date | string;
}

export interface CustomerOrder {
  readonly id: string;
  readonly status: OrderStatus;
  readonly createdAt: Date | string;
  readonly subtotal: number;
  readonly shipping: number;
  readonly discount: number;
  readonly total: number;
  readonly cancellationReason: string | null;
  readonly cancelledAt: Date | string | null;
  readonly paymentExpiresAt: Date | string | null;
  readonly replacedByOrderId: string | null;
  readonly recreatedFromOrderId: string | null;
  readonly trackingCode: string | null;
  readonly trackingUrl: string | null;
  readonly orderItems: readonly CustomerOrderItem[];
  readonly promotions: readonly CustomerOrderPromotion[];
  readonly shippingAddress: CustomerShippingAddress | null;
}

export interface CustomerOrderDetail extends CustomerOrder {
  readonly statusHistory: readonly CustomerStatusHistoryEntry[];
  readonly danfeUrl: string | null;
}
