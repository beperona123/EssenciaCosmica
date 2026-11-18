import { ExternalServiceError, InfrastructureError } from '@/lib/errors';

const mockSendMail = jest.fn();
const mockCreateTransport = jest.fn(() => ({ sendMail: mockSendMail }));
jest.mock('nodemailer', () => ({ __esModule: true, default: { createTransport: mockCreateTransport } }));

import { sendBrevoSmtpEmail } from './smtpSender';

const ORIGINAL = { user: process.env.BREVO_SMTP_USER, key: process.env.BREVO_SMTP_KEY };
const ATTACHMENT = { filename: 'logo.png', content: Buffer.from('png'), cid: 'logo@essencia', contentType: 'image/png' as const };

describe('sendBrevoSmtpEmail', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.BREVO_SMTP_USER = 'smtp-user@smtp-brevo.com';
    process.env.BREVO_SMTP_KEY = 'smtp-key';
  });

  afterAll(() => {
    process.env.BREVO_SMTP_USER = ORIGINAL.user;
    process.env.BREVO_SMTP_KEY = ORIGINAL.key;
  });

  it("sends through Brevo's SMTP relay with the fixed sender and the inline attachments", async () => {
    mockSendMail.mockResolvedValue({ messageId: '<abc@smtp-brevo.com>' });

    const result = await sendBrevoSmtpEmail({ to: 'a@test.com', subject: 'Subj', html: '<img src="cid:logo@essencia">', attachments: [ATTACHMENT] });

    expect(result).toEqual({ messageId: '<abc@smtp-brevo.com>' });
    expect(mockCreateTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        host: 'smtp-relay.brevo.com',
        port: 587,
        auth: { user: 'smtp-user@smtp-brevo.com', pass: 'smtp-key' },
      }),
    );
    expect(mockSendMail).toHaveBeenCalledWith({
      from: { address: 'noreply@lojaessenciacosmica.com.br', name: 'Essência Cósmica' },
      to: 'a@test.com',
      subject: 'Subj',
      html: '<img src="cid:logo@essencia">',
      attachments: [ATTACHMENT],
    });
  });

  it('fails closed, naming the setting, when the SMTP credentials are missing', async () => {
    delete process.env.BREVO_SMTP_KEY;
    await expect(sendBrevoSmtpEmail({ to: 'a@test.com', subject: 'S', html: '<p>x</p>', attachments: [] })).rejects.toThrow(
      InfrastructureError,
    );
    await expect(sendBrevoSmtpEmail({ to: 'a@test.com', subject: 'S', html: '<p>x</p>', attachments: [] })).rejects.toThrow(
      /BREVO_SMTP_KEY/,
    );
    expect(mockSendMail).not.toHaveBeenCalled();
  });

  it('wraps a relay failure as ExternalServiceError', async () => {
    mockSendMail.mockRejectedValue(new Error('535 Authentication failed'));
    await expect(sendBrevoSmtpEmail({ to: 'a@test.com', subject: 'Subj', html: '<p>x</p>', attachments: [] })).rejects.toThrow(
      ExternalServiceError,
    );
  });
});
