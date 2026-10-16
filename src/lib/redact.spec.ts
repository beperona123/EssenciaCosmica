import { redact } from './redact';

describe('redact', () => {
  it('masks secret-named keys at any nesting depth case-insensitively', () => {
    const input = {
      provider: 'DadosJah',
      operation: 'login',
      nested: {
        token: 'tok-123',
        accessToken: 'acc-456',
        password: 'pw',
        senha: '123',
        Secret: 'sec',
        apiKey: 'key-1',
        'api-key': 'key-2',
        Authorization: 'Bearer xyz',
        safeField: 'keep-me',
      },
    };

    expect(redact(input)).toEqual({
      provider: 'DadosJah',
      operation: 'login',
      nested: {
        token: '[REDACTED]',
        accessToken: '[REDACTED]',
        password: '[REDACTED]',
        senha: '[REDACTED]',
        Secret: '[REDACTED]',
        apiKey: '[REDACTED]',
        'api-key': '[REDACTED]',
        Authorization: '[REDACTED]',
        safeField: 'keep-me',
      },
    });
  });

  it('masks secret query parameters and JSON secret fields inside strings', () => {
    const raw =
      'POST https://api.abacatepay.com/v1/billing/create?webhookSecret=S3CR3T&id=1 body={"accessToken":"jwt-999","password":"my-pw","rejeicao":"IE invalida"}';
    const out = redact(raw);

    expect(out).not.toContain('S3CR3T');
    expect(out).not.toContain('jwt-999');
    expect(out).not.toContain('my-pw');
    expect(out).toContain('webhookSecret=[REDACTED]');
    expect(out).toContain('rejeicao');
    expect(out).toContain('IE invalida');
  });

  it('redacts inside a ProviderFailureContext body while preserving diagnostic fields', () => {
    const ctx = {
      provider: 'DadosJah',
      operation: 'emitNfe',
      status: 422,
      body: JSON.stringify({
        codigo: 215,
        mensagem: 'Rejeicao: Falha no schema XML',
        token: 'secret-token-value',
      }),
    };

    const out = redact(ctx);
    expect(out.provider).toBe('DadosJah');
    expect(out.operation).toBe('emitNfe');
    expect(out.status).toBe(422);
    expect(out.body).toContain('Rejeicao: Falha no schema XML');
    expect(out.body).not.toContain('secret-token-value');
    expect(out.body).toContain('[REDACTED]');
  });
});
