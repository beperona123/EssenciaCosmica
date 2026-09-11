import {
  BRAZILIAN_STATES,
  shippingBulkUpdateSchema,
  shippingSingleUpdateSchema,
} from './shipping.schema';

describe('shippingBulkUpdateSchema', () => {
  it('accepts a list of valid updates', () => {
    const parsed = shippingBulkUpdateSchema.parse({
      updates: [
        { state: 'SP', price: 25.5, isActive: true },
        { state: 'RJ', price: 0 },
      ],
    });
    expect(parsed.updates).toHaveLength(2);
    expect(parsed.updates[0]).toMatchObject({ state: 'SP', price: 25.5, isActive: true });
    expect(parsed.updates[1].isActive).toBeUndefined();
  });

  it.each(BRAZILIAN_STATES)('accepts the fixed state code %s', (state) => {
    expect(shippingBulkUpdateSchema.safeParse({ updates: [{ state, price: 10 }] }).success).toBe(true);
  });

  it('rejects an unknown state code', () => {
    const res = shippingBulkUpdateSchema.safeParse({ updates: [{ state: 'XX', price: 10 }] });
    expect(res.success).toBe(false);
  });

  it('rejects a lowercase state code', () => {
    const res = shippingBulkUpdateSchema.safeParse({ updates: [{ state: 'sp', price: 10 }] });
    expect(res.success).toBe(false);
  });

  it('rejects a negative price', () => {
    const res = shippingBulkUpdateSchema.safeParse({ updates: [{ state: 'SP', price: -1 }] });
    expect(res.success).toBe(false);
  });

  it('accepts a zero price', () => {
    expect(shippingBulkUpdateSchema.safeParse({ updates: [{ state: 'SP', price: 0 }] }).success).toBe(true);
  });

  it('rejects a missing price', () => {
    const res = shippingBulkUpdateSchema.safeParse({ updates: [{ state: 'SP' }] });
    expect(res.success).toBe(false);
  });

  it('accepts an empty updates list', () => {
    expect(shippingBulkUpdateSchema.safeParse({ updates: [] }).success).toBe(true);
  });
});

describe('shippingSingleUpdateSchema', () => {
  it('accepts price and isActive together', () => {
    const parsed = shippingSingleUpdateSchema.parse({ price: 12.34, isActive: false });
    expect(parsed).toEqual({ price: 12.34, isActive: false });
  });

  it('accepts price alone', () => {
    expect(shippingSingleUpdateSchema.safeParse({ price: 5 }).success).toBe(true);
  });

  it('accepts isActive alone', () => {
    expect(shippingSingleUpdateSchema.safeParse({ isActive: true }).success).toBe(true);
  });

  it('accepts an empty payload', () => {
    expect(shippingSingleUpdateSchema.safeParse({}).success).toBe(true);
  });

  it('rejects a negative price', () => {
    const res = shippingSingleUpdateSchema.safeParse({ price: -0.01 });
    expect(res.success).toBe(false);
  });

  it('accepts a zero price', () => {
    expect(shippingSingleUpdateSchema.safeParse({ price: 0 }).success).toBe(true);
  });
});
