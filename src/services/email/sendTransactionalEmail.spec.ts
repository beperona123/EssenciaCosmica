import { ExternalServiceError } from '@/lib/errors';

const mockSendSmtp = jest.fn();
jest.mock('./smtpSender', () => ({ sendBrevoSmtpEmail: (...args: unknown[]) => mockSendSmtp(...args) }));

const mockGetStoreConfig = jest.fn();
jest.mock('@/services/config/store-config.service', () => ({ get: () => mockGetStoreConfig() }));

import { sendTransactionalEmail } from './sendTransactionalEmail';
import { __resetReachabilityCache } from './emailImages';

const ORIGINAL = { ...process.env };
const originalFetch = global.fetch;

const EMAIL = {
  to: 'a@test.com',
  subject: 'Assunto',
  template: 'generic' as const,
  vars: { title: 'Título', previewText: 'Prévia', content: '<p>Olá</p>' },
  raw: ['content'],
};

const imageHead = { ok: true, headers: { get: () => 'image/png' } };
const brevoOk = { ok: true, json: async () => ({ messageId: 'api-1' }) };

function fetchCalls(method: 'HEAD' | 'POST') {
  return (global.fetch as jest.Mock).mock.calls.filter(([, init]) => (init?.method ?? 'GET') === method);
}

function apiHtml(): string {
  const [, init] = fetchCalls('POST')[0];
  return JSON.parse(init.body).htmlContent;
}

describe('sendTransactionalEmail (transactional-email-presentation "Email images are delivered reliably")', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env = { ...ORIGINAL, NEXT_PUBLIC_APP_URL: 'https://essencia.example', BREVO_API_KEY: 'api-key' };
    delete process.env.MOCK_OTP;
    __resetReachabilityCache();
    global.fetch = jest.fn();
    mockGetStoreConfig.mockResolvedValue({ cnpj: '', razaoSocial: '', instagramUrl: 'https://instagram.com/essencia' });
    mockSendSmtp.mockResolvedValue({ messageId: 'smtp-1' });
  });

  afterAll(() => {
    process.env = ORIGINAL;
    global.fetch = originalFetch;
  });

  it('sends nothing while the email mock is on (test tier) and does not log recipient', async () => {
    process.env.APP_ENV = 'test';
    process.env.MOCK_OTP = '123456';
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    await expect(sendTransactionalEmail(EMAIL)).resolves.toBeNull();
    expect(global.fetch).not.toHaveBeenCalled();
    expect(mockSendSmtp).not.toHaveBeenCalled();
    const logged = warnSpy.mock.calls.flat().join(' ');
    // A deliberate skip is a warning naming the subject (the integration suites
    // read it), never an error — errors mean a real send failure.
    expect(logged).toContain(EMAIL.subject);
    expect(logged).not.toContain('a@test.com');
    expect(errorSpy).not.toHaveBeenCalled();
    warnSpy.mockRestore();
    errorSpy.mockRestore();
  });

  it('dev sends through the SMTP relay with every image inline, never the HTTP API', async () => {
    process.env.APP_ENV = 'dev';
    process.env.NEXT_PUBLIC_APP_URL = 'http://localhost:3000';

    await expect(sendTransactionalEmail(EMAIL)).resolves.toEqual({ messageId: 'smtp-1' });

    expect(global.fetch).not.toHaveBeenCalled();
    const [{ to, subject, html, attachments }] = mockSendSmtp.mock.calls[0];
    expect(to).toBe('a@test.com');
    expect(subject).toBe('Assunto');
    const srcs = [...html.matchAll(/<img[^>]+src="([^"]+)"/g)].map((m: RegExpMatchArray) => m[1]);
    expect(srcs.length).toBeGreaterThan(0);
    for (const src of srcs) {
      expect(src).toMatch(/^cid:/);
      expect(attachments.some((a: { cid: string }) => `cid:${a.cid}` === src)).toBe(true);
    }
    expect(html).not.toContain('localhost');
  });

  it.each(['staging', 'production'])('%s sends through the HTTP API with public image URLs when they respond', async (tier) => {
    process.env.APP_ENV = tier;
    (global.fetch as jest.Mock).mockImplementation((_url, init) => Promise.resolve(init?.method === 'HEAD' ? imageHead : brevoOk));

    await expect(sendTransactionalEmail(EMAIL)).resolves.toEqual({ messageId: 'api-1' });

    expect(mockSendSmtp).not.toHaveBeenCalled();
    const srcs = [...apiHtml().matchAll(/<img[^>]+src="([^"]+)"/g)].map((m) => m[1]);
    expect(srcs.length).toBeGreaterThan(0);
    for (const src of srcs) expect(src.startsWith('https://essencia.example/images/')).toBe(true);
  });

  it('staging mail uses only the staging host or inline images when Cloudflare Access blocks /images/* — never production host', async () => {
    process.env.APP_ENV = 'staging';
    process.env.NEXT_PUBLIC_APP_URL = 'https://staging.lojaessenciacosmica.com.br';
    (global.fetch as jest.Mock).mockImplementation((_url, init) => Promise.resolve(init?.method === 'HEAD' ? imageHead : brevoOk));

    await sendTransactionalEmail(EMAIL);
    const stagingHtml = apiHtml();
    expect(stagingHtml).toContain('https://staging.lojaessenciacosmica.com.br/images/');
    expect(stagingHtml).not.toContain('https://lojaessenciacosmica.com.br');

    __resetReachabilityCache();
    (global.fetch as jest.Mock).mockImplementation((_url, init) =>
      Promise.resolve(init?.method === 'HEAD' ? { ok: true, headers: { get: () => 'text/html; charset=utf-8' } } : brevoOk),
    );
    await sendTransactionalEmail(EMAIL);
    const smtpHtml = mockSendSmtp.mock.calls[0][0].html as string;
    expect(smtpHtml).toContain('src="cid:');
    expect(smtpHtml).not.toContain('https://lojaessenciacosmica.com.br');
  });

  it('falls back to SMTP with inline images when the public images do not respond', async () => {
    process.env.APP_ENV = 'production';
    (global.fetch as jest.Mock).mockImplementation((_url, init) =>
      Promise.resolve(init?.method === 'HEAD' ? { ok: false, headers: { get: () => 'text/html' } } : brevoOk),
    );

    await expect(sendTransactionalEmail(EMAIL)).resolves.toEqual({ messageId: 'smtp-1' });

    expect(fetchCalls('POST')).toHaveLength(0);
    expect(mockSendSmtp.mock.calls[0][0].html).toContain('src="cid:');
  });

  it('falls back to SMTP when the HTTP API send fails', async () => {
    process.env.APP_ENV = 'production';
    (global.fetch as jest.Mock).mockImplementation((_url, init) =>
      Promise.resolve(init?.method === 'HEAD' ? imageHead : { ok: false, status: 500, json: async () => ({}) }),
    );

    await expect(sendTransactionalEmail(EMAIL)).resolves.toEqual({ messageId: 'smtp-1' });
    expect(mockSendSmtp.mock.calls[0][0].html).toContain('src="cid:');
  });

  it('fails with ExternalServiceError only when the SMTP fallback fails too', async () => {
    process.env.APP_ENV = 'production';
    (global.fetch as jest.Mock).mockImplementation((_url, init) =>
      Promise.resolve(init?.method === 'HEAD' ? imageHead : { ok: false, status: 500, json: async () => ({}) }),
    );
    mockSendSmtp.mockRejectedValue(new ExternalServiceError('smtp down'));

    await expect(sendTransactionalEmail(EMAIL)).rejects.toThrow(ExternalServiceError);
  });

  it('test tier uses the HTTP API only: no image probe and no SMTP fallback', async () => {
    process.env.APP_ENV = 'test';
    (global.fetch as jest.Mock).mockResolvedValue({ ok: false, status: 401, json: async () => ({}) });

    await expect(sendTransactionalEmail(EMAIL)).rejects.toThrow(ExternalServiceError);
    expect(fetchCalls('HEAD')).toHaveLength(0);
    expect(mockSendSmtp).not.toHaveBeenCalled();
  });

  it('every email carries the shared footer from the store config', async () => {
    process.env.APP_ENV = 'test';
    (global.fetch as jest.Mock).mockResolvedValue(brevoOk);

    await sendTransactionalEmail(EMAIL);

    const html = apiHtml();
    expect(html).toContain('69.137.874 JULIANA DA SILVA SOUZA - CNPJ: 69.137.874/0001-91. Todos os direitos reservados.');
    expect(html).toContain('href="https://instagram.com/essencia"');
    expect(html).toContain('Feliz partida, até o próximo encontro.<br>Essência Cósmica');
    expect(html).not.toMatch(/\{\{\w+\}\}/);
  });
});
