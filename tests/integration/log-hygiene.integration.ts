/**
 * `log-hygiene` — ensures server logs carry no sensitive data in real end-to-end flows.
 * Proves that database unique violations and SMTP rejections originating in API routes
 * and Server Actions have their sensitive fixture values (CPFs, emails, driver details,
 * SMTP rejected addresses and response texts) redacted before reaching console.error,
 * while keeping diagnostic fields (constraint, table, sqlState, error codes).
 */

import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { db } from '@/prisma/db';
import { redis } from '@/lib/redis';
import { toActionError } from '@/lib/actionError';
import { POST as registerPOST } from '@/app/api/auth/register/route';
import { POST as registerOtpPOST } from '@/app/api/auth/register-otp/route';
import { __setFailNextEmailSend, __clearSentEmails } from './__mocks__/email.service';

const FIXTURE_CPF = '52998224725';
const FIXTURE_EMAIL = 'ana@exemplo.com.br';

async function withCapturedConsoleError<T>(fn: () => Promise<T>): Promise<{ result: T; output: string }> {
  const original = console.error;
  const captured: string[] = [];
  console.error = (...args: unknown[]) => {
    captured.push(
      args
        .map((arg) => (typeof arg === 'object' && arg !== null ? JSON.stringify(arg) : String(arg)))
        .join(' ')
    );
  };
  try {
    const result = await fn();
    return { result, output: captured.join('\n') };
  } finally {
    console.error = original;
  }
}

describe('log-hygiene integration', () => {
  beforeEach(async () => {
    await db.runtime().execute(db.sql.public.Address.delete().build());
    await db.runtime().execute(db.sql.public.Session.delete().build());
    await db.runtime().execute(db.sql.public.User.delete().build());
    await redis.flushdb();
    __clearSentEmails();
  });

  it('drives a route into a database unique constraint violation without logging the sensitive CPF value', async () => {
    // 1. Seed an existing user with FIXTURE_CPF
    await db.orm.public.User.create({
      id: crypto.randomUUID(),
      email: 'owner@exemplo.com.br',
      name: 'Owner Existente',
      cpf: '529.982.247-25',
      passwordHash: 'dummy-hash',
      updatedAt: new Date(),
    });

    // 2. Prepare register token in Redis for a new email
    const newEmail = 'novo-com-mesmo-cpf@exemplo.com.br';
    const registerToken = 'token-reg-12345';
    await redis.set(`register_token:${registerToken}`, newEmail, 'EX', 1800);

    // 3. Post to /api/auth/register with the duplicate CPF
    const req = new NextRequest('http://localhost/api/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: newEmail,
        password: 'SenhaForte123!',
        name: 'Novo Usuario',
        phone: '(11) 98888-7777',
        cpf: '529.982.247-25',
        registerToken,
        address: {
          cep: '01001-000',
          street: 'Praça da Sé',
          number: '100',
          district: 'Sé',
          city: 'São Paulo',
          state: 'SP',
        },
      }),
    });

    const { result: response, output: logged } = await withCapturedConsoleError(async () => {
      return registerPOST(req);
    });

    expect(response.status).toBe(500);
    // The CPF digits must not appear in server logs
    expect(logged).not.toContain(FIXTURE_CPF);
    // Detail string must not leak
    expect(logged).not.toContain(`Key (cpf)=(${FIXTURE_CPF})`);
    // Diagnostic constraint and table must be kept
    expect(logged).toContain('User_cpf_key');
    expect(logged).toContain('User');
    expect(logged).toContain('23505');
  });

  it('drives an action into a database unique constraint violation without logging the sensitive CPF value', async () => {
    // 1. Seed User A with FIXTURE_CPF and User B without CPF
    await db.orm.public.User.create({
      id: crypto.randomUUID(),
      email: 'usera@exemplo.com.br',
      name: 'Usuario A',
      cpf: FIXTURE_CPF,
      passwordHash: 'dummy-hash-a',
      updatedAt: new Date(),
    });

    const userB = await db.orm.public.User.create({
      id: crypto.randomUUID(),
      email: 'userb@exemplo.com.br',
      name: 'Usuario B',
      passwordHash: 'dummy-hash-b',
      updatedAt: new Date(),
    });

    // 2. Simulate a Server Action mutation that attempts to update User B's CPF to User A's CPF
    const fakeAction = async () => {
      try {
        await db.orm.public.User.where({ id: userB.id }).update({
          cpf: FIXTURE_CPF,
        });
        return { success: true };
      } catch (error) {
        return toActionError(error, 'updateUserCpfAction');
      }
    };

    const { result, output: logged } = await withCapturedConsoleError(fakeAction);

    expect(result).toEqual({
      error: 'Erro interno no servidor.',
      code: 'INTERNAL_SERVER_ERROR',
    });
    // The CPF must not appear in server logs
    expect(logged).not.toContain(FIXTURE_CPF);
    expect(logged).not.toContain(`Key (cpf)=(${FIXTURE_CPF})`);
    // Diagnostic info kept
    expect(logged).toContain('User_cpf_key');
    expect(logged).toContain('User');
    expect(logged).toContain('23505');
  });

  it('drives a route into a mocked SMTP rejection without logging recipient email or SMTP response text', async () => {
    const smtpError = Object.assign(new Error('Greeting failed: 550 User unknown'), {
      code: 'EENVELOPE',
      command: 'RCPT TO',
      responseCode: 550,
      rejected: [FIXTURE_EMAIL],
      response: `550 5.1.1 <${FIXTURE_EMAIL}>: Recipient address rejected: User unknown`,
    });

    __setFailNextEmailSend(smtpError);

    const req = new NextRequest('http://localhost/api/auth/register-otp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '127.0.0.1' },
      body: JSON.stringify({ email: FIXTURE_EMAIL }),
    });

    const { result: response, output: logged } = await withCapturedConsoleError(async () => {
      return registerOtpPOST(req);
    });

    expect(response.status).toBe(502);
    // Recipient email must not appear in server logs
    expect(logged).not.toContain(FIXTURE_EMAIL);
    // SMTP server response text must not appear
    expect(logged).not.toContain('Recipient address rejected: User unknown');
    // Diagnostic codes are kept
    expect(logged).toContain('EENVELOPE');
    expect(logged).toContain('RCPT TO');
    expect(logged).toContain('550');
  });
});
