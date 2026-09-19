import { ExternalServiceError } from '@/lib/errors';

const originalFetch = global.fetch;
const originalApiKey = process.env.BREVO_API_KEY;
const originalMockOtp = process.env.MOCK_OTP;

import { sendOTPEmail, sendGoogleAccountNoticeEmail, sendExistingAccountNoticeEmail } from './email.service';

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
      await expect(sendOTPEmail('admin@test.com', '123456')).rejects.toThrow(ExternalServiceError);
    });

    it('resolves with the Brevo response body when the send succeeds', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({
        ok: true,
        json: async () => ({ messageId: 'msg-1' }),
      });
      await expect(sendOTPEmail('admin@test.com', '123456')).resolves.toEqual({ messageId: 'msg-1' });
    });
  });

  describe('sendGoogleAccountNoticeEmail', () => {
    it('throws ExternalServiceError, not a bare Error, when Brevo responds non-ok', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({ ok: false, status: 401, json: async () => ({}) });
      await expect(sendGoogleAccountNoticeEmail('user@test.com')).rejects.toThrow(ExternalServiceError);
    });
  });

  describe('sendExistingAccountNoticeEmail', () => {
    it('throws ExternalServiceError, not a bare Error, when Brevo responds non-ok', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({ ok: false, status: 401, json: async () => ({}) });
      await expect(sendExistingAccountNoticeEmail('user@test.com')).rejects.toThrow(ExternalServiceError);
    });
  });
});
