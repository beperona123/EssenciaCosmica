import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { PriceChangeNotice } from '../PriceChangeNotice';

describe('PriceChangeNotice (fix-cart-reprices-after-batch-launch)', () => {
  it('names the product with the old and new price', () => {
    render(<PriceChangeNotice changes={[{ productId: 'p1', name: 'Desejo', from: 80, to: 100 }]} />);

    expect(screen.getByRole('status')).toHaveTextContent(
      'O preço de Desejo mudou de R$ 80,00 para R$ 100,00 desde que você o adicionou.',
    );
  });

  it('renders nothing when no price changed', () => {
    const { container } = render(<PriceChangeNotice changes={[]} />);

    expect(container).toBeEmptyDOMElement();
  });
});
