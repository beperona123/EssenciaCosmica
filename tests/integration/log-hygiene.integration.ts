/**
 * `log-hygiene` — ensures server logs carry no sensitive data in real end-to-end flows.
 * Proves that database unique violations and SMTP rejections originating in API routes
 * and Server Actions have their sensitive fixture values (emails, driver details,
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
import { clearWorkerRedis } from './workerRedis';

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
    await clearWorkerRedis();
    __clearSentEmails();
  });

  it('drives a route into a database unique constraint violation without logging the sensitive e-mail', async () => {
    // CPF is no longer unique (profile-cpf-shared), so the e-mail key is the unique value left on User.
    // /api/auth/register checks the e-mail before inserting, so the violation only happens on a
    // double submit: another request commits the same e-mail between that check and the insert.
    const registerToken = 'token-reg-12345';
    await redis.set(`register_token:${registerToken}`, FIXTURE_EMAIL, 'EX', 1800);

    const req = new NextRequest('http://localhost/api/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        agreeToTerms: true,
        email: FIXTURE_EMAIL,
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

    const originalTransaction = db.transaction;
    db.transaction = (async (...args: Parameters<typeof db.transaction>) => {
      await db.orm.public.User.create({
        id: crypto.randomUUID(),
        email: FIXTURE_EMAIL,
        name: 'Pedido Concorrente',
        passwordHash: 'dummy-hash',
        updatedAt: new Date(),
      });
      return originalTransaction.apply(db, args);
    }) as typeof db.transaction;

    let outcome: { result: Response; output: string };
    try {
      outcome = await withCapturedConsoleError(async () => registerPOST(req));
    } finally {
      db.transaction = originalTransaction;
    }
    const { result: response, output: logged } = outcome;

    expect(response.status).toBe(500);
    // The e-mail must not appear in server logs
    expect(logged).not.toContain(FIXTURE_EMAIL);
    // Detail string must not leak
    expect(logged).not.toContain(`Key (email)=(${FIXTURE_EMAIL})`);
    // Diagnostic constraint and table must be kept
    expect(logged).toContain('User_email_key');
    expect(logged).toContain('User');
    expect(logged).toContain('23505');
  });

  it('drives an action into a database unique constraint violation without logging the sensitive e-mail', async () => {
    // 1. Seed User A with FIXTURE_EMAIL and User B with another e-mail
    await db.orm.public.User.create({
      id: crypto.randomUUID(),
      email: FIXTURE_EMAIL,
      name: 'Usuario A',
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

    // 2. Simulate a Server Action mutation that attempts to update User B's e-mail to User A's e-mail
    const fakeAction = async () => {
      try {
        await db.orm.public.User.where({ id: userB.id }).update({
          email: FIXTURE_EMAIL,
        });
        return { success: true };
      } catch (error) {
        return toActionError(error, 'updateUserEmailAction');
      }
    };

    const { result, output: logged } = await withCapturedConsoleError(fakeAction);

    expect(result).toEqual({
      error: 'Erro interno no servidor.',
      code: 'INTERNAL_SERVER_ERROR',
    });
    // The e-mail must not appear in server logs
    expect(logged).not.toContain(FIXTURE_EMAIL);
    expect(logged).not.toContain(`Key (email)=(${FIXTURE_EMAIL})`);
    // Diagnostic info kept
    expect(logged).toContain('User_email_key');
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
