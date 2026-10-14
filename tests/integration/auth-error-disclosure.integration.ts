/**
 * `user-safe-error-messages` — what the auth routes disclose. A registration-
 * or reset-code request answers the same whether or not the email has an
 * account (even when the email can't be delivered), and invalid input comes
 * back as a short message plus per-field `details`, never joined Zod text.
 */
import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { db } from '@/prisma/db';
import { redis } from '@/lib/redis';
import { AuthService } from '@/services/auth.service';
import { hashPassword } from '@/lib/auth/password';
import { POST as registerOtpPOST } from '@/app/api/auth/register-otp/route';
import { POST as resetOtpPOST } from '@/app/api/auth/reset-otp/route';
import { POST as verifyOtpPOST } from '@/app/api/auth/verify-otp/route';
import { POST as resetVerifyPOST } from '@/app/api/auth/reset-verify/route';
import { POST as registerPOST } from '@/app/api/auth/register/route';
import { POST as loginPOST } from '@/app/api/auth/login/route';
import { POST as resetPasswordPOST } from '@/app/api/auth/reset-password/route';
import { __setFailNextEmailSend } from './__mocks__/email.service';

const EXISTING_EMAIL = 'existing-owner@test.com';
const NEW_EMAIL = 'brand-new@test.com';

async function seedLocalUser(email = EXISTING_EMAIL) {
  return db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'Existing Owner',
    passwordHash: await hashPassword('Senha-Forte-123'),
    updatedAt: new Date(),
  });
}

function post(path: string, body: unknown, ip = '127.0.0.1') {
  return new NextRequest(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
    body: JSON.stringify(body),
  });
}

async function call(handler: (req: NextRequest) => Promise<Response> | Response, req: NextRequest) {
  const res = await handler(req);
  return { status: res.status, body: await res.json() };
}

/**
 * Runs `fn` with `console.error` captured. `jest` isn't an ambient global
 * under this ESM integration config (see orders-pix.integration.ts), so no
 * `jest.spyOn` — patch and restore in `finally`.
 */
async function withCapturedErrorLog<T>(fn: () => Promise<T>): Promise<{ result: T; logged: string }> {
  const original = console.error;
  const lines: string[] = [];
  console.error = (...args: unknown[]) => {
    lines.push(args.map((arg) => (arg instanceof Error ? `${arg.message} ${String(arg.cause ?? '')}` : String(arg))).join(' '));
  };
  try {
    return { result: await fn(), logged: lines.join('\n') };
  } finally {
    console.error = original;
  }
}

describe('auth error disclosure (routes + DB + Redis)', () => {
  beforeEach(() => {
    __setFailNextEmailSend(false);
  });

  describe('POST /api/auth/register-otp', () => {
    it('answers an existing and a new email identically when delivery succeeds', async () => {
      await seedLocalUser();

      const existing = await call(registerOtpPOST, post('/api/auth/register-otp', { email: EXISTING_EMAIL }));
      const fresh = await call(registerOtpPOST, post('/api/auth/register-otp', { email: NEW_EMAIL }));

      expect(existing).toEqual({ status: 200, body: { success: true } });
      expect(fresh).toEqual(existing);
    });

    it('answers an existing and a new email identically when delivery fails, with no subject or provider text', async () => {
      await seedLocalUser();

      const { result: [existing, fresh], logged } = await withCapturedErrorLog(async () => {
        __setFailNextEmailSend(true);
        const a = await call(registerOtpPOST, post('/api/auth/register-otp', { email: EXISTING_EMAIL }));
        __setFailNextEmailSend(true);
        const b = await call(registerOtpPOST, post('/api/auth/register-otp', { email: NEW_EMAIL }));
        return [a, b] as const;
      });

      expect(existing.status).toBe(502);
      expect(existing.body).toEqual({
        error: 'Não foi possível enviar o e-mail agora. Tente novamente em instantes.',
        code: 'EMAIL_DELIVERY_FAILED',
      });
      expect(fresh).toEqual(existing);
      expect(JSON.stringify(existing.body)).not.toMatch(/Conta existente|Failed to send/);
      // The full failure, subject included, is in the server log.
      expect(logged).toContain('Conta existente');
      expect(logged).toContain('/api/auth/register-otp');
    });
  });

  describe('POST /api/auth/reset-otp', () => {
    it('an unknown email gets the same 200 a known one does, and no usable code is stored', async () => {
      await seedLocalUser();

      const unknown = await call(resetOtpPOST, post('/api/auth/reset-otp', { email: 'nobody@test.com' }));
      const known = await call(resetOtpPOST, post('/api/auth/reset-otp', { email: EXISTING_EMAIL }));

      expect(unknown).toEqual({ status: 200, body: { success: true } });
      expect(known).toEqual(unknown);
      // Only a decoy: not the hash of the code this env emails (MOCK_OTP).
      const stored = await redis.get(`otp:reset:${AuthService.hashValue('nobody@test.com')}`);
      expect(stored).not.toBeNull();
      expect(stored).not.toBe(AuthService.hashValue(process.env.MOCK_OTP ?? '123456'));
    });

    it('a known email whose code cannot be delivered still gets the same 200', async () => {
      await seedLocalUser();
      __setFailNextEmailSend(true);

      const { result: res, logged } = await withCapturedErrorLog(() =>
        call(resetOtpPOST, post('/api/auth/reset-otp', { email: EXISTING_EMAIL })),
      );

      expect(res).toEqual({ status: 200, body: { success: true } });
      expect(logged).toContain('requestPasswordReset');
    });
  });

  // auth "Verification does not reveal the account": a wrong guess right after
  // requesting a code answers the same whether or not a real code was sent.
  describe('verifying a guessed code right after requesting one', () => {
    it('sign-up: an existing account and a new email answer the same', async () => {
      await seedLocalUser();
      await call(registerOtpPOST, post('/api/auth/register-otp', { email: EXISTING_EMAIL }));
      await call(registerOtpPOST, post('/api/auth/register-otp', { email: NEW_EMAIL }));

      const existing = await call(verifyOtpPOST, post('/api/auth/verify-otp', { email: EXISTING_EMAIL, code: '000000' }));
      const fresh = await call(verifyOtpPOST, post('/api/auth/verify-otp', { email: NEW_EMAIL, code: '000000' }));

      expect(existing).toEqual({ status: 401, body: { error: 'Código incorreto. Confira e tente novamente.', code: 'OTP_INVALID' } });
      expect(fresh).toEqual(existing);
    });

    it('recovery: an unknown email and a known one answer the same', async () => {
      await seedLocalUser();
      await call(resetOtpPOST, post('/api/auth/reset-otp', { email: 'nobody@test.com' }));
      await call(resetOtpPOST, post('/api/auth/reset-otp', { email: EXISTING_EMAIL }));

      const unknown = await call(resetVerifyPOST, post('/api/auth/reset-verify', { email: 'nobody@test.com', code: '000000' }));
      const known = await call(resetVerifyPOST, post('/api/auth/reset-verify', { email: EXISTING_EMAIL, code: '000000' }));

      expect(unknown).toEqual({ status: 401, body: { error: 'Código incorreto. Confira e tente novamente.', code: 'OTP_INVALID' } });
      expect(known).toEqual(unknown);
    });
  });

  describe('code verification', () => {
    it.each([
      ['/api/auth/verify-otp', verifyOtpPOST, 'register'],
      ['/api/auth/reset-verify', resetVerifyPOST, 'reset'],
    ])('%s: no stored code → OTP_EXPIRED, wrong code → OTP_INVALID, both with pt-BR copy', async (path, handler, prefix) => {
      const email = 'verify@test.com';

      const expired = await call(handler, post(path, { email, code: '123456' }));
      expect(expired.status).toBe(401);
      expect(expired.body).toEqual({ error: 'Seu código expirou. Solicite um novo.', code: 'OTP_EXPIRED' });

      await redis.set(`otp:${prefix}:${AuthService.hashValue(email)}`, AuthService.hashValue('654321'), 'EX', 900);
      const wrong = await call(handler, post(path, { email, code: '123456' }));
      expect(wrong.status).toBe(401);
      expect(wrong.body).toEqual({ error: 'Código incorreto. Confira e tente novamente.', code: 'OTP_INVALID' });
    });
  });

  describe('invalid payloads', () => {
    it.each([
      ['/api/auth/register', registerPOST, { email: 'not-an-email', registerToken: 't' }],
      ['/api/auth/login', loginPOST, { email: 'not-an-email', password: '' }],
      ['/api/auth/reset-password', resetPasswordPOST, { resetToken: 't', password: '1' }],
    ])('%s → VALIDATION_ERROR with a short message and per-field details', async (path, handler, payload) => {
      const res = await call(handler, post(path, payload));

      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION_ERROR');
      const fields = (res.body.details as { fields: Record<string, string[]> }).fields;
      expect(Object.keys(fields).length).toBeGreaterThan(0);
      for (const messages of Object.values(fields)) {
        expect(messages.every((message) => typeof message === 'string' && message.length > 0)).toBe(true);
      }
      // The summary is one field's own copy (the form still says what to fix), never a join.
      expect(Object.values(fields).flat()).toContain(res.body.error);
    });
  });
});
