import { isForeignKeyViolation } from './isForeignKeyViolation';

describe('isForeignKeyViolation', () => {
  it.each([
    ['sqlState on the error', { sqlState: '23503', constraint: 'OrderItem_batchId_fkey' }],
    ['code on the pg cause', { cause: { code: '23503', constraint: 'OrderItem_batchId_fkey' } }],
  ])('recognises %s', (_label, error) => {
    expect(isForeignKeyViolation(error)).toBe(true);
  });

  it.each([
    ['a unique violation', { sqlState: '23505' }],
    ['a plain Error', new Error('boom')],
    ['null', null],
    ['a string', '23503'],
  ])('rejects %s', (_label, error) => {
    expect(isForeignKeyViolation(error)).toBe(false);
  });

  it('matches one constraint only when asked', () => {
    const error = { sqlState: '23503', constraint: 'OrderItem_batchId_fkey' };
    expect(isForeignKeyViolation(error, 'OrderItem_batchId_fkey')).toBe(true);
    expect(isForeignKeyViolation(error, 'Other_fkey')).toBe(false);
  });
});
