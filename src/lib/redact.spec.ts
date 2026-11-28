import { redact, serializeError } from './redact';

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

  it('masks D1 personal and secret keys at any depth and in arrays, leaving ids and statuses alone', () => {
    const input = {
      id: 'usr_12345',
      orderId: 'ord_67890',
      status: 'CONFIRMED',
      statusCode: 200,
      personal: {
        cpf: '52998224725',
        cnpj: '12345678000190',
        email: 'cliente@exemplo.com.br',
        phone: '11987654321',
        telefone: '1133334444',
        name: 'Maria Silva',
        nome: 'João Santos',
        recipientName: 'Carlos Lima',
        street: 'Rua das Flores',
        logradouro: 'Avenida Brasil',
        number: '123',
        complement: 'Apto 45',
        district: 'Centro',
        neighborhood: 'Bela Vista',
        bairro: 'Jardins',
        address: 'Rua das Flores, 123',
        endereco: 'Avenida Brasil, 456',
        cep: '01001-000',
      },
      secrets: {
        refreshToken: 'rt-12345',
        idToken: 'id-token-xyz',
        cookie: 'session_cookie=abc',
        brCode: '00020126580014br.gov.bcb.pix',
        pixCode: 'pix-copy-paste-code',
        qrCode: 'qr-code-raw-string',
        brCodeBase64: 'iVBORw0KGgoAAAANSUhEUgAA',
        xml: '<nfeProc versao="4.00"><NFe></NFe></nfeProc>',
        requestPayloadJson: '{"cartId":"123"}',
        otp: '123456',
        code: '654321',
      },
      nonOtpCode: {
        code: 'ERR_UNIQUE_VIOLATION',
      },
      items: [
        {
          id: 'item-1',
          name: 'Produto Seguro',
          email: 'notif@exemplo.com.br',
        },
      ],
    };

    const out = redact(input);
    expect(out.id).toBe('usr_12345');
    expect(out.orderId).toBe('ord_67890');
    expect(out.status).toBe('CONFIRMED');
    expect(out.statusCode).toBe(200);
    expect(out.nonOtpCode.code).toBe('ERR_UNIQUE_VIOLATION');
    expect(out.items[0].id).toBe('item-1');

    for (const key of Object.keys(input.personal)) {
      expect((out.personal as Record<string, unknown>)[key]).toBe('[REDACTED]');
    }
    for (const key of Object.keys(input.secrets)) {
      expect((out.secrets as Record<string, unknown>)[key]).toBe('[REDACTED]');
    }
    expect(out.items[0].email).toBe('[REDACTED]');
  });

  it('finishes on a cyclic object without hanging or throwing', () => {
    const cyclic: Record<string, unknown> = { safe: 'ok', name: 'Maria Silva' };
    cyclic.self = cyclic;

    expect(() => redact(cyclic)).not.toThrow();
    const out = redact(cyclic);
    expect(out.safe).toBe('ok');
    expect(out.name).toBe('[REDACTED]');
  });

  it('string pass masks CPF (masked and unmasked), CNPJ, email, BR phone, JWT, and Key (column)=(value)', () => {
    const raw = [
      'CPF formatado 529.982.247-25 e desformatado 52998224725',
      'CNPJ formatado 12.345.678/0001-90 e desformatado 12345678000190',
      'Email contato: ana.silva+teste@exemplo.com.br para envio',
      'Telefones: +55 (11) 98765-4321, 11987654321 e +551133334444',
      'Token jwt eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHvdv_V_pWw_k-w',
      'Erro do banco: Key (cpf)=(52998224725) already exists.',
      'Outro campo: Key (email)=(ana@exemplo.com.br) already exists.',
    ].join('\n');

    const out = redact(raw);

    expect(out).not.toContain('529.982.247-25');
    expect(out).not.toContain('52998224725');
    expect(out).not.toContain('12.345.678/0001-90');
    expect(out).not.toContain('12345678000190');
    expect(out).not.toContain('ana.silva+teste@exemplo.com.br');
    expect(out).not.toContain('98765-4321');
    expect(out).not.toContain('11987654321');
    expect(out).not.toContain('33334444');
    expect(out).not.toContain('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9');
    expect(out).toContain('Key (cpf)=([REDACTED]) already exists.');
    expect(out).toContain('Key (email)=([REDACTED]) already exists.');
  });

  it('masks valid e-mails, e-mails inside URLs, and JWTs while leaving near-misses intact', () => {
    const cases: Array<[string, string]> = [
      ['Contato: ana.silva+teste@exemplo.com.br!', 'Contato: [REDACTED]!'],
      ['user_name-1@sub.domain.co', '[REDACTED]'],
      ['mailto:suporte@lojaessenciacosmica.com.br', 'mailto:[REDACTED]'],
      [
        'https://exemplo.com.br/callback?email=cliente@exemplo.com.br&next=/',
        'https://exemplo.com.br/callback?email=[REDACTED]&next=/',
      ],
      ['https://user:pass@exemplo.com.br/path', 'https://user:[REDACTED]/path'],
      [
        'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHvdv_V_pWw_k-w',
        'Bearer [REDACTED]',
      ],
      ['jwt: eyJabc.def_123.ghi-456;', 'jwt: [REDACTED];'],
      // Near-misses must not be masked
      ['user@localhost', 'user@localhost'],
      ['@exemplo.com', '@exemplo.com'],
      ['user@.com', 'user@.com'],
      ['eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ', 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ'],
      ['eyJ.abc.def', 'eyJ.abc.def'],
      ['eyJabc..def', 'eyJabc..def'],
      ['a.a.a.a.', 'a.a.a.a.'],
      ['99999', '99999'],
      ['eyJeyJeyJ', 'eyJeyJeyJ'],
    ];

    for (const [input, expected] of cases) {
      expect(redact(input)).toBe(expected);
    }
  });
});

describe('serializeError', () => {
  it('serializes Prisma Next SqlQueryError while omitting detail and redacting sensitive values', () => {
    class SqlQueryError extends Error {
      code = 'P2002';
      sqlState = '23505';
      constraint = 'User_cpf_key';
      table = 'User';
      column = 'cpf';
      detail = 'Key (cpf)=(52998224725) already exists.';
      cause?: unknown;
    }
    const pgCause = {
      name: 'error',
      code: '23505',
      table: 'User',
      constraint: 'User_cpf_key',
      detail: 'Key (cpf)=(52998224725) already exists.',
      message: 'duplicate key value violates unique constraint "User_cpf_key" for ana@exemplo.com.br',
    };
    const prismaErr = new SqlQueryError('Unique constraint failed on the fields: (`cpf`)');
    prismaErr.cause = pgCause;

    const serialized = serializeError(prismaErr);
    expect(serialized.name).toBe('SqlQueryError');
    expect(serialized.code).toBe('P2002');
    expect(serialized.sqlState).toBe('23505');
    expect(serialized.constraint).toBe('User_cpf_key');
    expect(serialized.table).toBe('User');
    expect(serialized.column).toBe('cpf');
    expect((serialized as Record<string, unknown>).detail).toBeUndefined();

    const json = JSON.stringify(serialized);
    expect(json).not.toContain('52998224725');
    expect(json).not.toContain('ana@exemplo.com.br');
  });

  it('serializes nodemailer EENVELOPE error omitting rejected and response', () => {
    const mailErr = Object.assign(new Error('Greeting failed: 550 User unknown'), {
      code: 'EENVELOPE',
      command: 'RCPT TO',
      responseCode: 550,
      rejected: ['ana@exemplo.com.br'],
      response: '550 5.1.1 <ana@exemplo.com.br>: Recipient address rejected: User unknown',
    });

    const serialized = serializeError(mailErr);
    expect(serialized.name).toBe('Error');
    expect(serialized.code).toBe('EENVELOPE');
    expect(serialized.command).toBe('RCPT TO');
    expect(serialized.responseCode).toBe(550);
    expect((serialized as Record<string, unknown>).rejected).toBeUndefined();
    expect((serialized as Record<string, unknown>).response).toBeUndefined();

    const json = JSON.stringify(serialized);
    expect(json).not.toContain('ana@exemplo.com.br');
  });

  it('serializes error whose cause holds a checkout payload with personal data redacted', () => {
    const checkoutPayload = {
      cpf: '52998224725',
      phone: '11987654321',
      name: 'Maria Silva',
      street: 'Rua das Flores',
      number: '123',
      district: 'Centro',
      cep: '01001-000',
    };
    const err = new Error('Checkout processing failed');
    err.cause = checkoutPayload;

    const serialized = serializeError(err);
    const json = JSON.stringify(serialized);
    expect(json).not.toContain('52998224725');
    expect(json).not.toContain('11987654321');
    expect(json).not.toContain('Maria Silva');
    expect(json).not.toContain('Rua das Flores');
    expect(json).not.toContain('01001-000');
  });

  it('finishes on a cyclic error cause chain and serializes each error at most once', () => {
    const errA = new Error('Error A');
    const errB = new Error('Error B');
    errA.cause = errB;
    errB.cause = errA;

    expect(() => serializeError(errA)).not.toThrow();
    const serialized = serializeError(errA);
    expect(serialized.message).toBe('Error A');
    expect(serialized.cause).toBeDefined();
    expect((serialized.cause as Record<string, unknown>).message).toBe('Error B');
  });
});


describe('redact hardening (fix-dispatch-error-capture)', () => {
  const PII = 'cpf 123.456.789-09 mail maria@example.com tok eyJhbGciOi.eyJzdWIiOi.abcdef12345 hdr Bearer abc123def end';

  function expectMasked(text: string) {
    expect(text).not.toContain('123.456.789-09');
    expect(text).not.toContain('maria@example.com');
    expect(text).not.toContain('eyJhbGciOi');
    expect(text).not.toContain('abc123def');
    expect(text).toContain('[REDACTED]');
  }

  it('masks a Bearer token in a string', () => {
    expect(redact('Authorization failed for Bearer abc123def.xyz')).toBe('Authorization failed for Bearer [REDACTED]');
  });

  it('masks a sensitive key whose string value is cut by the cap', () => {
    expect(redact('{"error":"x","cpf":"123.4')).toBe('{"error":"x","cpf":"[REDACTED]');
  });

  it('masks a value cut right after a backslash', () => {
    expect(redact('{"error":"x","cpf":"123.4\\')).toBe('{"error":"x","cpf":"[REDACTED]');
  });

  it('masks a value cut after a backslash and a newline that is not a stack frame', () => {
    expect(redact('{"a":1,"name":"Maria \\\nSilva')).toBe('{"a":1,"name":"[REDACTED]');
  });

  it('keeps stack frames after an unclosed value', () => {
    const out = redact('{"cpf":"123.4\n    at Foo.bar (file.ts:1:1)');
    expect(out).toBe('{"cpf":"[REDACTED]\n    at Foo.bar (file.ts:1:1)');
  });

  it('stays linear on a long unclosed value', () => {
    const start = Date.now();
    redact('{"cpf":"' + '\\a'.repeat(50000));
    expect(Date.now() - start).toBeLessThan(500);
  });

  it('masks a nested Error cause carrying PII through the allow-list projection', () => {
    const out = redact({ provider: { cause: new Error(PII) } });
    expectMasked(JSON.stringify(out));
  });

  it('masks an Error at every level of a three-level cause chain', () => {
    const c = new Error(`c ${PII}`);
    const b = new Error(`b ${PII}`, { cause: c });
    const a = new Error(`a ${PII}`, { cause: b });
    const json = JSON.stringify(redact({ e: a }));
    expectMasked(json);
    expect(json.match(/\[REDACTED\]/g)!.length).toBeGreaterThanOrEqual(12);
  });

  it('stops a ten-level chain at the bound', () => {
    let err = new Error('level-10');
    for (let i = 9; i >= 1; i -= 1) err = new Error(`level-${i}`, { cause: err });
    const json = JSON.stringify(redact({ e: err }));
    expect(json).toContain('level-1');
    expect(json).not.toContain('level-10');
    expect(json).toContain('[TRUNCATED]');
  });

  it('terminates on a cycle', () => {
    const a = new Error('a');
    const b = new Error('b');
    a.cause = b;
    b.cause = a;
    expect(() => redact({ e: a })).not.toThrow();
    expect(JSON.stringify(redact({ e: a }))).toContain('[CIRCULAR]');
  });

  it('masks an Error inside an array and inside a plain object', () => {
    expectMasked(JSON.stringify(redact([new Error(PII)])));
    expectMasked(JSON.stringify(redact({ a: { b: new Error(PII) } })));
  });

  it('never copies an own enumerable field of an Error (a request body)', () => {
    const err = Object.assign(new Error('boom'), { config: { data: '{"cpf":"123.456.789-09"}' } });
    const json = JSON.stringify(redact({ e: err }));
    expect(json).not.toContain('123.456.789-09');
    expect(json).not.toContain('config');
  });

  it('serializeError masks provider.cause', () => {
    const err = Object.assign(new Error('x'), { provider: { cause: new Error(PII) } });
    expectMasked(JSON.stringify(serializeError(err)));
  });
});

describe('redact string cap (fix-redact-quadratic-regex 1.3, owner decision 2026-11-26)', () => {
  it('keeps the first 4096 characters of a long string and says how many were cut', () => {
    const out = redact('x'.repeat(10_000));
    expect(out.startsWith('x'.repeat(4096))).toBe(true);
    expect(out).toBe(`${'x'.repeat(4096)}…[cortado 5904 caracteres]`);
  });

  it('leaves a string of exactly 4096 characters untouched', () => {
    expect(redact('y'.repeat(4096))).toBe('y'.repeat(4096));
  });

  it('masks before cutting, so an e-mail across the cut never leaks in part', () => {
    const out = redact(`${'a '.repeat(2046)}joao.silva@example.com ${'b'.repeat(5000)}`);
    expect(out).not.toContain('joao');
    expect(out).toContain('…[cortado');
  });

  it('caps strings nested in objects too', () => {
    const out = redact({ body: 'z'.repeat(5000) });
    expect(out.body).toBe(`${'z'.repeat(4096)}…[cortado 904 caracteres]`);
  });
});
