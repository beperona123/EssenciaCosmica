import { canEmitNfe, findUnlaunchedItem, isBatchLaunched } from './unlaunchedItem';

const NOW = new Date('2026-11-18T12:00:00.000Z');
const PAST = '2026-11-10T00:00:00.000Z';
const FUTURE = '2026-12-01T00:00:00.000Z';

describe('isBatchLaunched', () => {
  it.each([
    ['ACTIVE, no date', { status: 'ACTIVE', launchDate: null }, true],
    ['ACTIVE with a future date (launched early by hand)', { status: 'ACTIVE', launchDate: FUTURE }, true],
    ['SOLD_OUT, no date', { status: 'SOLD_OUT', launchDate: null }, true],
    ['SOLD_OUT, date passed', { status: 'SOLD_OUT', launchDate: PAST }, true],
    ['SOLD_OUT, date in the future (pre-sale sold out early)', { status: 'SOLD_OUT', launchDate: FUTURE }, false],
    ['PRE_SALE', { status: 'PRE_SALE', launchDate: PAST }, false],
    ['DRAFT', { status: 'DRAFT', launchDate: null }, false],
  ])('%s', (_label, batch, expected) => {
    expect(isBatchLaunched(batch, NOW)).toBe(expected);
  });

  it('treats the launch instant itself as launched (SOLD_OUT)', () => {
    expect(isBatchLaunched({ status: 'SOLD_OUT', launchDate: NOW.toISOString() }, NOW)).toBe(true);
    expect(isBatchLaunched({ status: 'SOLD_OUT', launchDate: new Date(NOW.getTime() + 1) }, NOW)).toBe(false);
  });

  it('a missing batch is not launched', () => {
    expect(isBatchLaunched(null, NOW)).toBe(false);
    expect(isBatchLaunched(undefined, NOW)).toBe(false);
  });
});

describe('findUnlaunchedItem', () => {
  it('returns the first item whose batch is not launched', () => {
    const items = [
      { productId: 'a', batch: { status: 'ACTIVE', launchDate: null } },
      { productId: 'b', batch: { status: 'SOLD_OUT', launchDate: FUTURE } },
      { productId: 'c', batch: { status: 'PRE_SALE', launchDate: FUTURE } },
    ];
    expect(findUnlaunchedItem(items, NOW)?.productId).toBe('b');
  });

  it('returns undefined when every item is launched, including a sold-out batch past its date', () => {
    const items = [
      { productId: 'a', batch: { status: 'ACTIVE', launchDate: null } },
      { productId: 'b', batch: { status: 'SOLD_OUT', launchDate: PAST } },
    ];
    expect(findUnlaunchedItem(items, NOW)).toBeUndefined();
  });

  it('an item with no batch counts as unlaunched', () => {
    expect(findUnlaunchedItem([{ productId: 'x', batch: null }], NOW)?.productId).toBe('x');
  });
});

describe('canEmitNfe', () => {
  it.each([
    ['PAYMENT_APPROVED', true],
    ['SEPARATING', true],
    ['SHIPPED', true],
    ['DELIVERED', true],
    ['AWAITING_PAYMENT', false],
    ['CANCELLED', false],
    ['REPLACED', false],
    [null, false],
    [undefined, false],
  ])('%s -> %s (batch launch state is irrelevant)', (status, expected) => {
    expect(canEmitNfe(status)).toBe(expected);
  });
});
