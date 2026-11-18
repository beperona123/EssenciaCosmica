import { compareBrowse, sortBrowse, type BrowseKey } from './catalogOrder';

const item = (over: Partial<BrowseKey> & { id: string }): BrowseKey => ({
  name: over.id,
  saleState: 'AVAILABLE',
  ...over,
});

const ids = (list: readonly BrowseKey[]) => list.map((p) => p.id);

describe('catalogOrder (storefront-live-data "Browse order of the product listing")', () => {
  it('Scenario: Unavailable products always last, even with more sales than every available product', () => {
    const sales = new Map([
      ['sold-out', 99],
      ['a', 1],
    ]);
    const sorted = sortBrowse([item({ id: 'sold-out', saleState: 'OUT_OF_STOCK' }), item({ id: 'a' })], sales);
    expect(ids(sorted)).toEqual(['a', 'sold-out']);
  });

  it('Scenario: Best seller first among available', () => {
    const sales = new Map([
      ['two', 2],
      ['five', 5],
    ]);
    expect(ids(sortBrowse([item({ id: 'two' }), item({ id: 'five' })], sales))).toEqual(['five', 'two']);
  });

  it('Scenario: No sales data falls back to alphabetical in pt-BR, ignoring case and accents', () => {
    const sorted = sortBrowse(
      [item({ id: '1', name: 'bruma' }), item({ id: '2', name: 'Água' }), item({ id: '3', name: 'Cravo' })],
      new Map(),
    );
    expect(sorted.map((p) => p.name)).toEqual(['Água', 'bruma', 'Cravo']);
  });

  it('Scenario: Ties are deterministic - same availability, sales and name fall back to id ascending', () => {
    const list = [item({ id: 'b', name: 'Mesmo' }), item({ id: 'a', name: 'mesmo' })];
    expect(ids(sortBrowse(list, new Map()))).toEqual(['a', 'b']);
    expect(ids(sortBrowse([...list].reverse(), new Map()))).toEqual(['a', 'b']);
  });

  it('Scenario: Pre-sale with units is ordered with the available products', () => {
    const sales = new Map([['pre', 3]]);
    const sorted = sortBrowse(
      [item({ id: 'out', saleState: 'OUT_OF_STOCK' }), item({ id: 'pre', saleState: 'PRE_SALE' }), item({ id: 'x' })],
      sales,
    );
    expect(ids(sorted)).toEqual(['pre', 'x', 'out']);
  });

  it('orders unavailable products among themselves by the same key', () => {
    const sales = new Map([['o2', 4]]);
    const sorted = sortBrowse(
      [item({ id: 'o1', saleState: 'OUT_OF_STOCK' }), item({ id: 'o2', saleState: 'OUT_OF_STOCK' })],
      sales,
    );
    expect(ids(sorted)).toEqual(['o2', 'o1']);
  });

  it('does not mutate its input and returns the same products', () => {
    const list = [item({ id: 'b' }), item({ id: 'a' })];
    const copy = [...list];
    const sorted = sortBrowse(list, new Map());
    expect(list).toEqual(copy);
    expect(sorted).toHaveLength(2);
  });

  it('compareBrowse is antisymmetric', () => {
    const a = item({ id: 'a' });
    const b = item({ id: 'b' });
    expect(Math.sign(compareBrowse(a, b, 0, 0))).toBe(-Math.sign(compareBrowse(b, a, 0, 0)));
  });
});
