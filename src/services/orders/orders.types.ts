import type { AppliedPromotion, RejectedCoupon } from '@/services/promotions/promotions.types';
import type { QuoteForCartResult, ShippingQuoteOption } from '@/services/shipping/shipping-quote.service';
import type { OrderStatus } from '@/lib/constants/order-status';
import type { DiscountType } from '@/lib/constants/promotion';

/** One requested cart line: which product, how many units. */
export interface CartLineInput {
  readonly productId: string;
  readonly quantity: number;
}

/**
 * Everything `priceCart` needs. Shipping is never taken from the client —
 * `toCep`/`toState` (from the buyer's chosen address) drive a server-computed
 * carrier quote (`ShippingQuoteService.quoteForCart`); `shippingServiceId`
 * is which quoted option the buyer picked (omitted picks the first option —
 * the initial quote, before the buyer has seen the list). See
 * `checkout-shipping-quote` design D4.
 */
export interface PriceCartInput {
  readonly lines: readonly CartLineInput[];
  readonly couponCodes: readonly string[];
  readonly userId: string | null;
  readonly toCep: string;
  readonly toState: string;
  readonly shippingServiceId?: number;
}

/** A requested line resolved to a concrete batch and server-priced unit cost. */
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
  /** The service id actually priced — `shippingServiceId` when given and quoted, else the first option. */
  readonly shippingServiceId: number;
  readonly shippingOptions: readonly ShippingQuoteOption[];
  readonly shippingEstimated: boolean;
  readonly applied: readonly AppliedPromotion[];
  /** Typed coupons that exist but do not apply, with the unmet condition. */
  readonly rejected: readonly RejectedCoupon[];
  readonly discount: number;
  readonly total: number;
  /**
   * The full carrier quote behind `shipping`/`shippingOptions` — used by
   * `createOrder` to call `ShippingQuoteService.lockForOrder` without a
   * second (possibly divergent) carrier call. Internal: never serialize this
   * to the client (it carries the raw carrier response).
   */
  readonly shippingQuote: QuoteForCartResult;
}

/** Result of `OrderService.createOrder` — enough for the route to respond and redirect. */
export interface CreatedOrder {
  readonly id: string;
  readonly status: string;
}

/** An address book entry the caller has already verified belongs to the buyer. */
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

/** Everything `createOrder` needs beyond `priceCart`'s inputs. */
export interface CreateOrderInput {
  readonly lines: readonly CartLineInput[];
  readonly couponCodes: readonly string[];
  readonly address: OwnedAddress;
  readonly shippingServiceId?: number;
  /**
   * The total the buyer was shown and confirmed. `createOrder` writes nothing
   * and throws `PriceChangedError` when the server total differs
   * (`customer-order-lifecycle`: "An order is placed only at the total the buyer confirmed").
   */
  readonly expectedTotal: number;
  /** Required only when the buyer has no `User.cpf` on file yet. */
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
