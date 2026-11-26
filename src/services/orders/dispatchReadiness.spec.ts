import { isReadyToDispatch, isPresaleBatch, summarizePresale, type ReadinessInput } from './dispatchReadiness';

const now = new Date('2026-11-24T12:00:00Z');
const past = '2026-11-20T00:00:00Z';
const future = '2026-12-20T00:00:00Z';

const ready = (over: Partial<ReadinessInput> = {}): ReadinessInput => ({
  order: { status: 'PAYMENT_APPROVED', manualHandlingRequired: false },
  shipment: { status: 'DRAFT' },
  quote: { lockedAt: '2026-11-21T00:00:00Z', isEstimated: false },
  fiscalDocuments: [{ status: 'AUTHORIZED', chave: 'k', createdAt: '2026-11-21T00:00:00Z' }],
  items: [{ batch: { status: 'ACTIVE', launchDate: past } }],
  now,
  ...over,
});

describe('isReadyToDispatch', () => {
  it('is true when every precondition holds', () => {
    expect(isReadyToDispatch(ready())).toBe(true);
  });

  it.each([
    ['unpaid order', { order: { status: 'AWAITING_PAYMENT' } }],
    ['manual handling', { order: { status: 'SEPARATING', manualHandlingRequired: true } }],
    ['no shipment', { shipment: null }],
    ['non-draft shipment', { shipment: { status: 'LABEL_BOUGHT' } }],
    ['draft waiting for its label to be confirmed', { shipment: { status: 'DRAFT', superfreteOrderId: 'sf-1' } }],
    ['unlocked quote', { quote: { lockedAt: null, isEstimated: false } }],
    ['estimated quote', { quote: { lockedAt: past, isEstimated: true } }],
    ['no NF-e', { fiscalDocuments: [] }],
    ['NF-e superseded by an errored one', {
      fiscalDocuments: [
        { id: 'a', status: 'AUTHORIZED', chave: 'k', supersededById: 'b', createdAt: past },
        { id: 'b', status: 'ERROR', createdAt: '2026-11-22T00:00:00Z' },
      ],
    }],
    ['authorized NF-e without chave', { fiscalDocuments: [{ status: 'AUTHORIZED', createdAt: past }] }],
    ['no items', { items: [] }],
    ['PRE_SALE batch', { items: [{ batch: { status: 'PRE_SALE', launchDate: future } }] }],
    ['SOLD_OUT before its date', { items: [{ batch: { status: 'SOLD_OUT', launchDate: future } }] }],
    ['one unlaunched item among launched', {
      items: [{ batch: { status: 'ACTIVE' } }, { batch: { status: 'PRE_SALE', launchDate: future } }],
    }],
  ] as Array<[string, Partial<ReadinessInput>]>)('is false for %s', (_name, over) => {
    expect(isReadyToDispatch(ready(over))).toBe(false);
  });

  it('is true for a SOLD_OUT batch whose date has passed', () => {
    expect(isReadyToDispatch(ready({ items: [{ batch: { status: 'SOLD_OUT', launchDate: past } }] }))).toBe(true);
  });
});

describe('pre-sale detection', () => {
  it('treats PRE_SALE or any launchDate as sold in pre-sale', () => {
    expect(isPresaleBatch({ status: 'PRE_SALE', launchDate: future })).toBe(true);
    expect(isPresaleBatch({ status: 'ACTIVE', launchDate: past })).toBe(true);
    expect(isPresaleBatch({ status: 'SOLD_OUT', launchDate: future })).toBe(true);
    expect(isPresaleBatch({ status: 'ACTIVE', launchDate: null })).toBe(false);
    expect(isPresaleBatch(null)).toBe(false);
  });

  it('summarizes products, the latest launch date and whether every pre-sale item launched', () => {
    const summary = summarizePresale(
      [
        { batch: { status: 'ACTIVE', launchDate: past }, product: { name: 'A' } },
        { batch: { status: 'PRE_SALE', launchDate: future }, product: { name: 'B' } },
        { batch: { status: 'ACTIVE', launchDate: null }, product: { name: 'C' } },
      ],
      now,
    );
    expect(summary).toEqual({ products: ['A', 'B'], launchDate: new Date(future).toISOString(), launched: false });
    expect(summarizePresale([{ batch: { status: 'ACTIVE' }, product: { name: 'C' } }], now)).toBeNull();
  });
});
