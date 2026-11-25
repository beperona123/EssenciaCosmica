import { ConflictError, ExternalServiceError, InfrastructureError, ValidationError } from './errors';
import { ADMIN_FAILURE_SENTENCES, adminFailureText } from './adminFailureText';

const provider = (status?: number) => ({ provider: 'superfrete', operation: 'checkout', status, body: 'CPF 123.456.789-09 nota 99' });

describe('adminFailureText', () => {
  it('lets a typed 4xx business message through (our own copy)', () => {
    expect(adminFailureText(new ConflictError('O envio mudou durante o despacho. Recarregue a página.'))).toBe(
      'O envio mudou durante o despacho. Recarregue a página.',
    );
    expect(adminFailureText(new ValidationError('Pedido sem cotação de frete.'))).toBe('Pedido sem cotação de frete.');
  });

  it('says access was refused for 401/403', () => {
    for (const status of [401, 403]) {
      expect(adminFailureText(new ExternalServiceError('x', { provider: provider(status) }))).toMatch(/avise quem cuida do sistema/i);
    }
  });

  it('asks to check order and invoice data for another 4xx', () => {
    expect(adminFailureText(new ExternalServiceError('x', { provider: provider(400) }))).toMatch(/confira os dados do pedido e da nota fiscal/i);
  });

  it('warns a payment may be pending for 5xx and for no status, and never says just "tente de novo"', () => {
    const expected = 'A SuperFrete não respondeu. Aguarde alguns minutos, atualize a página e confira o envio antes de tentar de novo.';
    expect(adminFailureText(new ExternalServiceError('x', { provider: provider(503) }))).toBe(expected);
    expect(adminFailureText(new ExternalServiceError('x', { provider: provider(undefined) }))).toBe(expected);
    expect(adminFailureText(new ExternalServiceError('x'))).toBe(expected);
  });

  it('uses the generic sentence for anything else and never leaks the message', () => {
    for (const err of [new TypeError('x is undefined at Foo.bar'), new InfrastructureError('db down'), 'str', undefined]) {
      expect(adminFailureText(err)).toBe(ADMIN_FAILURE_SENTENCES.generic);
    }
  });

  it('never carries the provider body, the exception message or technical tokens', () => {
    const forbidden = /Error|HTTP|\b[1-5]\d\d\b|undefined|\{|\bat \w+\.|ECONN|ETIMEDOUT/;
    for (const sentence of Object.values(ADMIN_FAILURE_SENTENCES)) {
      expect(sentence.trim().length).toBeGreaterThan(0);
      expect(sentence).not.toMatch(forbidden);
    }
    const out = adminFailureText(new ExternalServiceError('Bearer abc123def failed', { provider: provider(400) }));
    expect(out).not.toMatch(/abc123def|123\.456|failed/);
  });

  it('treats an ExternalServiceError with any other status as unreachable', () => {
    expect(adminFailureText(new ExternalServiceError('x', { provider: provider(200) }))).toBe(ADMIN_FAILURE_SENTENCES.unreachable);
    expect(adminFailureText(new ExternalServiceError('x', { provider: provider(302) }))).toBe(ADMIN_FAILURE_SENTENCES.unreachable);
  });

  it.each([408, 409, 429])('treats %s as unreachable, not as a refused request', (status) => {
    expect(adminFailureText(new ExternalServiceError('x', { provider: provider(status) }))).toBe(ADMIN_FAILURE_SENTENCES.unreachable);
  });

  it('has an unconfirmed sentence that does not blame SuperFrete', () => {
    expect(ADMIN_FAILURE_SENTENCES.unconfirmed).toBe(
      'Não foi possível confirmar o envio. Aguarde alguns minutos, atualize a página e confira o envio antes de tentar de novo.',
    );
  });
});
