import { isUniqueViolation } from './isUniqueViolation';

describe('isUniqueViolation', () => {
  it('recognises the driver error for a unique-constraint violation (sqlState 23505)', () => {
    expect(isUniqueViolation({ name: 'SqlQueryError', sqlState: '23505', constraint: 'User_email_key' })).toBe(true);
  });

  it('recognises it when only the pg cause carries the code', () => {
    expect(isUniqueViolation({ name: 'SqlQueryError', cause: { code: '23505' } })).toBe(true);
  });

  it('can be narrowed to one constraint', () => {
    const error = { sqlState: '23505', constraint: 'User_email_key' };
    expect(isUniqueViolation(error, 'User_email_key')).toBe(true);
    expect(isUniqueViolation(error, 'User_cpf_key')).toBe(false);
  });

  it.each([
    ['another SQL state', { sqlState: '23503', constraint: 'x' }],
    ['a plain Error', new Error('duplicate key value violates unique constraint')],
    ['null', null],
    ['a string', '23505'],
  ])('is false for %s', (_label, error) => {
    expect(isUniqueViolation(error)).toBe(false);
  });
});
