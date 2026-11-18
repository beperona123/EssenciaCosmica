import { priceChanges, quotedUnitPrices, priceChangeMessage } from './priceChanges';

const item = (productId: string, name: string, price: number) => ({
  productId,
  name,
  category: 'Óleo',
  image: '',
  price,
  quantity: 1,
});

describe('priceChanges (fix-cart-reprices-after-batch-launch)', () => {
  it('lists each line whose quoted unit price differs from the price it was added at', () => {
    const changes = priceChanges(
      [item('p1', 'Desejo', 80), item('p2', 'Calma', 50)],
      [
        { productId: 'p1', unitPrice: 100 },
        { productId: 'p2', unitPrice: 50 },
      ],
    );

    expect(changes).toEqual([{ productId: 'p1', name: 'Desejo', from: 80, to: 100 }]);
  });

  it('says nothing without a quote, and ignores a quote line the cart no longer has', () => {
    expect(priceChanges([item('p1', 'Desejo', 80)], null)).toEqual([]);
    expect(priceChanges([item('p1', 'Desejo', 80)], undefined)).toEqual([]);
    expect(priceChanges([item('p1', 'Desejo', 80)], [{ productId: 'gone', unitPrice: 1 }])).toEqual([]);
  });

  it('compares at cent precision', () => {
    expect(priceChanges([item('p1', 'Desejo', 0.1 + 0.2)], [{ productId: 'p1', unitPrice: 0.3 }])).toEqual([]);
  });

  it('words the notice in pt-BR with both prices', () => {
    // The BRL formatter separates the symbol with a no-break space.
    const message = priceChangeMessage({ productId: 'p1', name: 'Desejo', from: 80, to: 100 }).replace(/ /g, ' ');

    expect(message).toBe('O preço de Desejo mudou de R$ 80,00 para R$ 100,00 desde que você o adicionou.');
  });

  it('maps quote lines by product for display', () => {
    expect(quotedUnitPrices([{ productId: 'p1', unitPrice: 100 }])).toEqual({ p1: 100 });
    expect(quotedUnitPrices(undefined)).toEqual({});
  });
});
