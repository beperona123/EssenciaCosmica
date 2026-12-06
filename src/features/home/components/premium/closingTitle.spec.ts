import { closingTitle } from './closingTitle';

describe('closingTitle', () => {
  it('names the batch by the featured product sale state', () => {
    expect(closingTitle('AVAILABLE')).toBe('Lote atual');
    expect(closingTitle('PRE_SALE')).toBe('Pré-venda');
    expect(closingTitle('OUT_OF_STOCK')).toBe('Próximo lote');
  });

  it('points to the next batch when no product is featured', () => {
    expect(closingTitle(null)).toBe('Próximo lote');
  });
});
