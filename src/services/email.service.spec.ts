import { ExternalServiceError } from '@/lib/errors';

jest.mock('@/services/config/store-config.service', () => ({
  get: async () => ({ cnpj: '', razaoSocial: '', instagramUrl: null, whatsappUrl: null, tiktokUrl: null, contactEmail: null }),
}));

const originalFetch = global.fetch;
const originalApiKey = process.env.BREVO_API_KEY;
const originalMockOtp = process.env.MOCK_OTP;

import { sendOTPEmail, sendGoogleAccountNoticeEmail, sendExistingAccountNoticeEmail, sendEmailChangedNoticeEmail, sendPasswordAccountGoogleAttemptNoticeEmail, sendAdminStorefrontAttemptAlertEmail } from './email.service';
import { OTP_TTL_SECONDS } from './otpConfig';

function lastRequestBody(): { subject: string; htmlContent: string; to: Array<{ email: string }> } {
  const [, init] = (global.fetch as jest.Mock).mock.calls[0];
  return JSON.parse(init.body);
}

describe('email.service', () => {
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

  describe('sendOTPEmail', () => {
    it('throws ExternalServiceError, not a bare Error, when Brevo responds non-ok', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({ ok: false, status: 401, json: async () => ({}) });
      await expect(sendOTPEmail('admin@test.com', '123456', 'register')).rejects.toThrow(ExternalServiceError);
    });

    it('resolves with the Brevo response body when the send succeeds', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({ ok: true, json: async () => ({ messageId: 'msg-1' }) });
      await expect(sendOTPEmail('admin@test.com', '123456', 'register')).resolves.toEqual({ messageId: 'msg-1' });
    });

    it('uses the registration subject/body for purpose "register"', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({ ok: true, json: async () => ({ messageId: 'msg-1' }) });
      await sendOTPEmail('user@test.com', '123456', 'register');
      const body = lastRequestBody();
      expect(body.subject).toBe('Seu código para criar a conta');
      expect(body.htmlContent).toContain('Nenhuma conta é criada sem ele.');
      expect(body.htmlContent).toContain('criar sua conta');
      expect(body.htmlContent).not.toContain('redefinir a senha');
      expect(body.htmlContent).not.toContain('login administrativo');
    });

    it('shows the OTP validity as derived from OTP_TTL_SECONDS, not a hardcoded value', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({ ok: true, json: async () => ({ messageId: 'msg-1' }) });
      await sendOTPEmail('user@test.com', '123456', 'register');
      const body = lastRequestBody();
      expect(OTP_TTL_SECONDS % 60).toBe(0); // sanity: the email only ever shows whole minutes
      expect(body.htmlContent).toContain(`${OTP_TTL_SECONDS / 60} minutos`);
    });

    it('uses the password-reset subject/body for purpose "password-reset"', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({ ok: true, json: async () => ({ messageId: 'msg-1' }) });
      await sendOTPEmail('user@test.com', '123456', 'password-reset');
      const body = lastRequestBody();
      expect(body.subject).toBe('Seu código para redefinir a senha');
      expect(body.htmlContent).toContain('Sua senha continua a mesma.');
      expect(body.htmlContent).toContain('redefinir a senha');
      expect(body.htmlContent).not.toContain('criar sua conta');
      expect(body.htmlContent).not.toContain('login administrativo');
    });

    it('uses the admin-MFA subject/body for purpose "admin-mfa"', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({ ok: true, json: async () => ({ messageId: 'msg-1' }) });
      await sendOTPEmail('admin@test.com', '123456', 'admin-mfa');
      const body = lastRequestBody();
      expect(body.subject).toBe('Seu código de login administrativo');
      expect(body.htmlContent).toContain('painel administrativo');
      expect(body.htmlContent).toContain('troque a senha de administrador');
      expect(body.htmlContent).not.toContain('criar sua conta');
      expect(body.htmlContent).not.toContain('redefinir a senha');
    });

    it('uses the e-mail-change subject/body for purpose "email-change"', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({ ok: true, json: async () => ({ messageId: 'msg-1' }) });
      await sendOTPEmail('novo@test.com', '123456', 'email-change');
      const body = lastRequestBody();
      expect(body.to).toEqual([expect.objectContaining({ email: 'novo@test.com' })]);
      expect(body.subject).toBe('Seu código para confirmar o novo e-mail');
      expect(body.htmlContent).toContain('novo e-mail da sua conta');
      expect(body.htmlContent).toContain('O e-mail da sua conta continua o mesmo.');
      expect(body.htmlContent).toContain('123456');
      expect(body.htmlContent).not.toContain('criar sua conta');
      expect(body.htmlContent).not.toContain('redefinir a senha');
      expect(body.htmlContent).not.toContain('login administrativo');
    });

    it('renders the code as one contiguous, select-all string (copying yields exactly the six digits)', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({ ok: true, json: async () => ({ messageId: 'msg-1' }) });
      await sendOTPEmail('user@test.com', '482913', 'register');
      const html = lastRequestBody().htmlContent;

      const codeElements = [...html.matchAll(/<span class="otp-code"([^>]*)>([^<]*)<\/span>/g)];
      expect(codeElements).toHaveLength(1);
      const [, attributes, text] = codeElements[0];
      expect(text).toBe('482913');
      expect(attributes).toContain('user-select:all');
      // No digit of the code is split from the next by markup or whitespace anywhere in the email.
      expect(html).not.toMatch(/4\s*<[^>]+>\s*8\s*<[^>]+>\s*2/);
      expect(html).not.toMatch(/\{\{\w+\}\}/);
    });

    it('has no copy button and no link carrying the code', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({ ok: true, json: async () => ({ messageId: 'msg-1' }) });
      await sendOTPEmail('user@test.com', '482913', 'register');
      const html = lastRequestBody().htmlContent;

      expect(html).not.toMatch(/<button/i);
      for (const [, href] of html.matchAll(/href="([^"]*)"/g)) expect(href).not.toContain('482913');
    });

    it('rejects a code that is not exactly six digits', async () => {
      await expect(sendOTPEmail('user@test.com', '12345', 'register')).rejects.toThrow();
      expect(global.fetch).not.toHaveBeenCalled();
    });
  });

  describe('sendGoogleAccountNoticeEmail', () => {
    it('throws ExternalServiceError, not a bare Error, when Brevo responds non-ok', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({ ok: false, status: 401, json: async () => ({}) });
      await expect(sendGoogleAccountNoticeEmail('user@test.com')).rejects.toThrow(ExternalServiceError);
    });

    it('sends a subject that clearly states the email is about a Google-linked account', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({ ok: true, json: async () => ({ messageId: 'msg-1' }) });
      await sendGoogleAccountNoticeEmail('user@test.com');
      const body = lastRequestBody();
      expect(body.subject).toBe('Sua conta usa o login com o Google ✨');
      expect(body.htmlContent).toContain('Entrar com o Google');
      expect(body.htmlContent).not.toMatch(/\{\{\w+\}\}/);
    });
  });

  describe('sendExistingAccountNoticeEmail', () => {
    it('throws ExternalServiceError, not a bare Error, when Brevo responds non-ok', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({ ok: false, status: 401, json: async () => ({}) });
      await expect(sendExistingAccountNoticeEmail('user@test.com')).rejects.toThrow(ExternalServiceError);
    });

    it('sends a subject that says the address already has an account, with no emoji (security notice)', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({ ok: true, json: async () => ({ messageId: 'msg-1' }) });
      await sendExistingAccountNoticeEmail('user@test.com');
      const body = lastRequestBody();
      expect(body.subject).toBe('Já existe uma conta com este e-mail');
      expect(body.htmlContent).not.toMatch(/\{\{\w+\}\}/);
    });
  });

  describe('sendPasswordAccountGoogleAttemptNoticeEmail', () => {
    it('throws ExternalServiceError when Brevo responds non-ok', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({ ok: false, status: 401, json: async () => ({}) });
      await expect(sendPasswordAccountGoogleAttemptNoticeEmail('user@test.com')).rejects.toThrow(ExternalServiceError);
    });

    it('says the account uses a password and how to reset it', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({ ok: true, json: async () => ({ messageId: 'msg-1' }) });
      await sendPasswordAccountGoogleAttemptNoticeEmail('user@test.com');
      const body = lastRequestBody();
      expect(body.to).toEqual([expect.objectContaining({ email: 'user@test.com' })]);
      expect(body.htmlContent).toContain('Sua conta usa senha');
      expect(body.htmlContent).toContain('redefina-a');
      expect(body.htmlContent).not.toMatch(/\{\{\w+\}\}/);
    });
  });

  describe('sendAdminStorefrontAttemptAlertEmail', () => {
    it('throws ExternalServiceError when Brevo responds non-ok', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({ ok: false, status: 401, json: async () => ({}) });
      await expect(sendAdminStorefrontAttemptAlertEmail('admin@test.com', 'senha')).rejects.toThrow(ExternalServiceError);
    });

    it('names the method and /admin/login, and carries no sign-in link', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({ ok: true, json: async () => ({ messageId: 'msg-1' }) });
      await sendAdminStorefrontAttemptAlertEmail('admin@test.com', 'Google', new Date('2026-10-23T15:00:00Z'));
      const body = lastRequestBody();
      expect(body.htmlContent).toContain('conta de administrador');
      expect(body.htmlContent).toContain('Google');
      expect(body.htmlContent).toContain('23/10/2026');
      expect(body.htmlContent).toContain('/admin/login');
      expect(body.htmlContent).not.toMatch(/href="[^"]*(login|entrar)/i);
      expect(body.htmlContent).not.toMatch(/\{\{\w+\}\}/);
    });
  });

  describe('sendEmailChangedNoticeEmail', () => {
    it('throws ExternalServiceError, not a bare Error, when Brevo responds non-ok', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({ ok: false, status: 401, json: async () => ({}) });
      await expect(sendEmailChangedNoticeEmail('antigo@test.com', 'novo@test.com')).rejects.toThrow(ExternalServiceError);
    });

    it('goes to the previous address, says the account e-mail was changed, with no emoji (security notice)', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({ ok: true, json: async () => ({ messageId: 'msg-1' }) });
      await sendEmailChangedNoticeEmail('antigo@test.com', 'ana.souza@gmail.com');
      const body = lastRequestBody();
      expect(body.to).toEqual([expect.objectContaining({ email: 'antigo@test.com' })]);
      expect(body.subject).toBe('O e-mail da sua conta foi alterado');
      expect(body.htmlContent).toContain('Se não foi você');
      expect(body.htmlContent).not.toMatch(/\{\{\w+\}\}/);
    });

    it('shows the new address masked, never in full', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({ ok: true, json: async () => ({ messageId: 'msg-1' }) });
      await sendEmailChangedNoticeEmail('antigo@test.com', 'ana.souza@gmail.com');
      const html = lastRequestBody().htmlContent;
      expect(html).toContain('an***@g***.com');
      expect(html).not.toContain('ana.souza');
      expect(html).not.toContain('gmail.com');
    });

    it('escapes the masked address before putting it in the HTML', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({ ok: true, json: async () => ({ messageId: 'msg-1' }) });
      await sendEmailChangedNoticeEmail('antigo@test.com', '<script>@x.com');
      const html = lastRequestBody().htmlContent;
      expect(html).toContain('&lt;s***@x***.com');
      expect(html).not.toContain('<s***');
    });
  });
});
