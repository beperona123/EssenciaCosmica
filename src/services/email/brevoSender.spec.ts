import { ExternalServiceError } from '@/lib/errors';

const originalFetch = global.fetch;
const originalApiKey = process.env.BREVO_API_KEY;
const originalMockOtp = process.env.MOCK_OTP;

import { sendBrevoEmail } from './brevoSender';

describe('sendBrevoEmail', () => {
  beforeEach(() => {
    delete process.env.MOCK_OTP;
    process.env.BREVO_API_KEY = 'test-key';
    global.fetch = jest.fn();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  afterAll(() => {
    process.env.BREVO_API_KEY = originalApiKey;
    process.env.MOCK_OTP = originalMockOtp;
  });

  it('does not call fetch, returns null, and logs without recipient when BREVO_API_KEY is missing', async () => {
    delete process.env.BREVO_API_KEY;
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const result = await sendBrevoEmail({ to: 'a@test.com', subject: 'Subj', htmlContent: '<p>x</p>' });
    expect(result).toBeNull();
    expect(global.fetch).not.toHaveBeenCalled();
    const logged = warnSpy.mock.calls.flat().join(' ');
    expect(logged).not.toContain('a@test.com');
    warnSpy.mockRestore();
  });

  it('does not call fetch and returns null when MOCK_OTP is set', async () => {
    process.env.MOCK_OTP = '123456';
    const result = await sendBrevoEmail({ to: 'a@test.com', subject: 'Subj', htmlContent: '<p>x</p>' });
    expect(result).toBeNull();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('throws ExternalServiceError when Brevo responds non-ok', async () => {
    (global.fetch as jest.Mock).mockResolvedValue({ ok: false, status: 401, json: async () => ({}) });
    await expect(
      sendBrevoEmail({ to: 'a@test.com', subject: 'Subj', htmlContent: '<p>x</p>' }),
    ).rejects.toThrow(ExternalServiceError);
  });

  it('keeps the email subject in the internal message only and populates error.provider', async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: false,
      status: 401,
      text: async () => '{"code":"unauthorized","message":"Key not found"}',
    });

    const error = await sendBrevoEmail({ to: 'a@test.com', subject: 'Tentativa de cadastro - Conta existente', htmlContent: '<p>x</p>' }).catch(
      (e) => e,
    );

    expect(error).toBeInstanceOf(ExternalServiceError);
    expect(error.message).toContain('Tentativa de cadastro - Conta existente');
    expect(error.message).toContain('401');
    expect(error.userMessage).toBeUndefined();
    expect(error.provider).toEqual({
      provider: 'Brevo',
      operation: 'sendEmail',
      status: 401,
      body: '{"code":"unauthorized","message":"Key not found"}',
    });
  });

  it('keeps the network failure as the cause and in error.provider', async () => {
    const networkError = new TypeError('fetch failed');
    (global.fetch as jest.Mock).mockRejectedValue(networkError);

    const error = await sendBrevoEmail({ to: 'a@test.com', subject: 'Subj', htmlContent: '<p>x</p>' }).catch((e) => e);

    expect(error).toBeInstanceOf(ExternalServiceError);
    expect(error.cause).toBe(networkError);
    expect(error.provider).toEqual({
      provider: 'Brevo',
      operation: 'sendEmail',
      cause: networkError,
    });
  });

  it('resolves with the parsed Brevo response body when the send succeeds', async () => {
    (global.fetch as jest.Mock).mockResolvedValue({ ok: true, json: async () => ({ messageId: 'msg-1' }) });
    await expect(
      sendBrevoEmail({ to: 'a@test.com', subject: 'Subj', htmlContent: '<p>x</p>' }),
    ).resolves.toEqual({ messageId: 'msg-1' });
  });

  it('a success response without messageId fails loudly as ExternalServiceError (environment-tiers D5)', async () => {
    (global.fetch as jest.Mock).mockResolvedValue({ ok: true, json: async () => ({ id: 'msg-1' }) });
    await expect(
      sendBrevoEmail({ to: 'a@test.com', subject: 'Subj', htmlContent: '<p>x</p>' }),
    ).rejects.toThrow(ExternalServiceError);
  });

  it('the MOCK_OTP path never fabricates a Brevo response it could drift from', async () => {
    process.env.MOCK_OTP = '123456';
    await expect(sendBrevoEmail({ to: 'a@test.com', subject: 'S', htmlContent: '<p>x</p>' })).resolves.toBeNull();
  });

  it('sends the fixed sender identity and the given recipient/subject/html', async () => {
    (global.fetch as jest.Mock).mockResolvedValue({ ok: true, json: async () => ({ messageId: 'msg-1' }) });
    await sendBrevoEmail({ to: 'a@test.com', subject: 'Subj', htmlContent: '<p>x</p>' });

    const [url, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    const body = JSON.parse(init.body);
    expect(body.sender).toEqual({ email: 'noreply@lojaessenciacosmica.com.br', name: 'Essência Cósmica' });
    expect(body.to).toEqual([{ email: 'a@test.com' }]);
    expect(body.subject).toBe('Subj');
    expect(body.htmlContent).toBe('<p>x</p>');
  });
});
