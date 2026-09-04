import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import {
  OrderPromotionBreakdown,
  type OrderPromotionLine,
} from '../OrderPromotionBreakdown';

const line = (over: Partial<OrderPromotionLine> = {}): OrderPromotionLine => ({
  id: over.id ?? 'op-1',
  promotionId: over.promotionId ?? 'promo-1',
  code: over.code ?? null,
  name: over.name ?? 'Promoção',
  discountType: over.discountType ?? 'PERCENTAGE',
  value: over.value ?? 10,
  targetType: over.targetType ?? 'CART_TOTAL',
  appliedAmount: over.appliedAmount ?? 20,
});

describe('OrderPromotionBreakdown', () => {
  it('lists one row per promotion with name, code, rule and amount, plus a discount total', () => {
    render(
      <OrderPromotionBreakdown
        promotions={[
          line({ id: 'op-1', name: 'Boas-vindas', code: 'BEMVINDO10', discountType: 'PERCENTAGE', value: 10, appliedAmount: 20 }),
          line({ id: 'op-2', name: 'Frete fixo', code: null, discountType: 'FIXED', value: 25, appliedAmount: 15 }),
        ]}
        discountTotal={35}
      />,
    );

    expect(screen.getByText('Boas-vindas · BEMVINDO10 · 10%')).toBeInTheDocument();
    expect(screen.getByText('Frete fixo · R$ 25,00')).toBeInTheDocument();
    expect(screen.getByText('−R$ 20,00')).toBeInTheDocument();
    expect(screen.getByText('−R$ 15,00')).toBeInTheDocument();
    expect(screen.getByText('Desconto total')).toBeInTheDocument();
    expect(screen.getByText('−R$ 35,00')).toBeInTheDocument();
  });

  it('renders nothing when the order has no promotions', () => {
    const { container } = render(
      <OrderPromotionBreakdown promotions={[]} discountTotal={0} />,
    );

    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByText('Desconto total')).not.toBeInTheDocument();
    expect(screen.queryByText(/Desconto/)).not.toBeInTheDocument();
  });
});
