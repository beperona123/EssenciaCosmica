import { normalizeText, searchProducts, type SearchableProduct } from './catalogSearch';

const product = (over: Partial<SearchableProduct> & { id: string }): SearchableProduct => ({
  name: over.id,
  category: 'Óleo',
  aromaNotesJson: [],
  saleState: 'AVAILABLE',
  ...over,
});

const ids = (list: readonly SearchableProduct[]) => list.map((p) => p.id);

describe('normalizeText (storefront-live-data "Robust catalog search")', () => {
  it('strips accents, lower-cases, collapses punctuation and spaces, trims', () => {
    expect(normalizeText('  ÓLEO,   essencial! ')).toBe('oleo essencial');
    expect(normalizeText('Pré-venda: Água')).toBe('pre venda agua');
  });

  it('keeps digits and returns an empty string for punctuation only', () => {
    expect(normalizeText('10ml')).toBe('10ml');
    expect(normalizeText(' ,.;! ')).toBe('');
  });
});

describe('searchProducts', () => {
  const oleo = product({ id: 'oleo', name: 'Óleo Essencial' });

  it('Scenario: Unaccented query finds accented text', () => {
    expect(ids(searchProducts([oleo], 'oleo'))).toEqual(['oleo']);
  });

  it('Scenario: Accented query finds unaccented text', () => {
    const plain = product({ id: 'plain', name: 'Oleo Essencial' });
    expect(ids(searchProducts([plain], 'óleo'))).toEqual(['plain']);
  });

  it('Scenario: Case, spaces and punctuation are ignored', () => {
    expect(ids(searchProducts([oleo], '  ÓLEO,   essencial! '))).toEqual(['oleo']);
  });

  it('Scenario: Prefixes and partial words match', () => {
    expect(ids(searchProducts([oleo], 'ess'))).toEqual(['oleo']);
    expect(ids(searchProducts([oleo], 'ncial'))).toEqual(['oleo']);
  });

  it('Scenario: Words may match across fields (name and aroma notes)', () => {
    const p = product({ id: 'p', name: 'Desejo', aromaNotesJson: [{ name: 'Baunilha', description: 'Doce.' }] });
    expect(ids(searchProducts([p], 'desejo baunilha'))).toEqual(['p']);
  });

  it('matches the category and aroma descriptions', () => {
    const p = product({ id: 'p', name: 'Desejo', category: 'Blend', aromaNotesJson: [{ name: 'Rosa', description: 'Floral aveludado.' }] });
    expect(ids(searchProducts([p], 'blend'))).toEqual(['p']);
    expect(ids(searchProducts([p], 'aveludado'))).toEqual(['p']);
  });

  it('every query word must be found (words are AND-ed)', () => {
    expect(ids(searchProducts([oleo], 'oleo inexistente'))).toEqual([]);
  });

  it('Scenario: Nothing matches returns an empty list', () => {
    expect(searchProducts([oleo], 'zzz')).toEqual([]);
  });

  it('an empty query (after normalization) returns the list unchanged, in browse order', () => {
    const list = [product({ id: 'b' }), product({ id: 'a' })];
    expect(ids(searchProducts(list, ''))).toEqual(['b', 'a']);
    expect(ids(searchProducts(list, ' ,; '))).toEqual(['b', 'a']);
  });

  describe('ordering of matches', () => {
    it('Scenario: Available matches before unavailable matches, even when the unavailable name equals the query', () => {
      const exactButOut = product({ id: 'out', name: 'Lavanda', saleState: 'OUT_OF_STOCK' });
      const partialAvailable = product({ id: 'in', name: 'Óleo de Lavanda' });
      expect(ids(searchProducts([exactButOut, partialAvailable], 'lavanda'))).toEqual(['in', 'out']);
    });

    it('Scenario: Better match first among available - starts with beats contains', () => {
      const contains = product({ id: 'contains', name: 'Óleo de Lavanda' });
      const starts = product({ id: 'starts', name: 'Lavanda Cósmica' });
      expect(ids(searchProducts([contains, starts], 'lavanda'))).toEqual(['starts', 'contains']);
    });

    it('relevance tiers: equals, then starts with, then contains, then category or aroma only', () => {
      const exact = product({ id: 'exact', name: 'Lavanda' });
      const starts = product({ id: 'starts', name: 'Lavanda Cósmica' });
      const contains = product({ id: 'contains', name: 'Óleo de Lavanda' });
      const aromaOnly = product({ id: 'aroma', name: 'Desejo', aromaNotesJson: [{ name: 'Lavanda', description: '' }] });
      const shuffled = [aromaOnly, contains, starts, exact];
      expect(ids(searchProducts(shuffled, 'lavanda'))).toEqual(['exact', 'starts', 'contains', 'aroma']);
    });

    it('multi-word: every word a prefix of some name word counts as starts with', () => {
      const a = product({ id: 'a', name: 'Óleo Essencial de Rosa' });
      const b = product({ id: 'b', name: 'Rosa e Óleo' });
      const noise = product({ id: 'c', name: 'Banho de Óleo e Essência' });
      expect(ids(searchProducts([noise, a, b], 'ole ess'))).toEqual(['a', 'c']);
    });

    it('Scenario: Sales and name break relevance ties - equal relevance keeps the incoming browse order', () => {
      const first = product({ id: 'first', name: 'Rosa Alfa' });
      const second = product({ id: 'second', name: 'Rosa Beta' });
      expect(ids(searchProducts([first, second], 'rosa'))).toEqual(['first', 'second']);
      expect(ids(searchProducts([second, first], 'rosa'))).toEqual(['second', 'first']);
    });

    it('PRE_SALE counts as available', () => {
      const out = product({ id: 'out', name: 'Rosa', saleState: 'OUT_OF_STOCK' });
      const pre = product({ id: 'pre', name: 'Óleo de Rosa', saleState: 'PRE_SALE' });
      expect(ids(searchProducts([out, pre], 'rosa'))).toEqual(['pre', 'out']);
    });

    it('does not mutate its input', () => {
      const list = [product({ id: 'b', name: 'Rosa B' }), product({ id: 'a', name: 'Rosa A' })];
      const copy = [...list];
      searchProducts(list, 'rosa');
      expect(list).toEqual(copy);
    });
  });
});
