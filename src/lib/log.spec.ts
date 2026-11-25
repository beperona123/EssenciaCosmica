import { logError, logWarn, logWarnSafe } from './log';

describe('logWarn', () => {
  it('calls console.warn once with the prefixed, redacted message and never console.error', () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    logWarn('email', 'skipped for ana@example.com (CPF 529.982.247-25)');
    expect(warnSpy).toHaveBeenCalledTimes(1);
    const line = String(warnSpy.mock.calls[0]![0]);
    expect(line.startsWith('[email] ')).toBe(true);
    expect(line).not.toContain('ana@example.com');
    expect(line).not.toContain('529.982.247-25');
    expect(errorSpy).not.toHaveBeenCalled();
    warnSpy.mockRestore();
    errorSpy.mockRestore();
  });
});

describe('logError', () => {
  let consoleSpy: jest.SpyInstance;

  beforeEach(() => {
    consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleSpy.mockRestore();
  });

  it('calls console.error once, outputs redacted message and error without sensitive values', () => {
    class SqlQueryError extends Error {
      code = 'P2002';
      sqlState = '23505';
      constraint = 'User_cpf_key';
      table = 'User';
      column = 'cpf';
      detail = 'Key (cpf)=(52998224725) already exists.';
      cause?: unknown;
    }
    const prismaErr = new SqlQueryError('Unique constraint failed on the fields: (`cpf`)');
    prismaErr.cause = {
      name: 'error',
      code: '23505',
      table: 'User',
      constraint: 'User_cpf_key',
      detail: 'Key (cpf)=(52998224725) already exists.',
      message: 'duplicate key value violates unique constraint "User_cpf_key" for ana@exemplo.com.br',
    };

    logError('API Error', 'Failed with ana@exemplo.com.br and 52998224725', prismaErr);

    expect(consoleSpy).toHaveBeenCalledTimes(1);

    const [firstArg, secondArg] = consoleSpy.mock.calls[0];
    const combined = `${firstArg} ${JSON.stringify(secondArg)}`;

    expect(firstArg).toContain('[API Error]');
    expect(combined).not.toContain('52998224725');
    expect(combined).not.toContain('ana@exemplo.com.br');
    expect(combined).toContain('User_cpf_key');
    expect(combined).toContain('User');
    expect(combined).toContain('23505');
    expect(combined).toContain('P2002');
  });

  it('calls console.error once when error is omitted', () => {
    logError('Background', 'Processing task for user@exemplo.com');

    expect(consoleSpy).toHaveBeenCalledTimes(1);
    const [msg] = consoleSpy.mock.calls[0];
    expect(msg).toContain('[Background]');
    expect(msg).not.toContain('user@exemplo.com');
  });
});

describe('logWarnSafe', () => {
  let warnSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;

  beforeEach(() => {
    warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    warnSpy.mockRestore();
    errorSpy.mockRestore();
  });

  it('writes the same single warning as logWarn and nothing else when the log works', () => {
    logWarnSafe('Webhook', 'POST /api/x status=401 reason=secret-mismatch');

    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(String(warnSpy.mock.calls[0]![0])).toBe('[Webhook] POST /api/x status=401 reason=secret-mismatch');
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('never throws when the warning cannot be written, and leaves one constant line without the message', () => {
    warnSpy.mockImplementation(() => {
      throw new Error('stdout closed for ana@example.com');
    });

    expect(() => logWarnSafe('Webhook', 'secret-bearing message')).not.toThrow();
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(errorSpy.mock.calls[0]).toEqual(['[Log] failed to write a warning']);
  });

  it('never throws when the fallback line cannot be written either', () => {
    warnSpy.mockImplementation(() => {
      throw new Error('stdout closed');
    });
    errorSpy.mockImplementation(() => {
      throw new Error('stderr closed');
    });

    expect(() => logWarnSafe('Webhook', 'anything')).not.toThrow();
  });
});
