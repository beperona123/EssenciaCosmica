import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { AuthService } from '@/services/auth.service';
import { db } from '@/prisma/db';
import { hashPassword } from '@/lib/auth/password';
import { GET as configGET, PATCH as configPATCH } from '@/app/api/admin/config/route';
import { __resetCacheForTests } from '@/services/config/store-config.service';

const PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';

// The service caches the singleton in-process; the shared `beforeEach` in
// `setup.ts` truncates `StoreConfig` between tests, so the cache must be
// dropped too or a later test can read a row an earlier test's truncate
// already removed.
beforeEach(() => {
  __resetCacheForTests();
});

async function adminToken(): Promise<string> {
  const email = `admin-config-${crypto.randomUUID()}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'Config Admin',
    passwordHash: await hashPassword(PASSWORD),
    role: 'ADMIN',
    updatedAt: new Date(),
  });
  await AuthService.requestAdminMFA(email, PASSWORD, '127.0.0.1');
  const { accessToken } = await AuthService.verifyAdminMFA(email, PASSWORD, MFA_CODE, '127.0.0.1');
  return accessToken;
}

function get(token?: string) {
  return Promise.resolve(
    configGET(
      new NextRequest('http://localhost/api/admin/config', {
        headers: token ? { cookie: `adminAccessToken=${token}` } : {},
      }),
    ),
  );
}

function patch(token: string | undefined, body: unknown) {
  return Promise.resolve(
    configPATCH(
      new NextRequest('http://localhost/api/admin/config', {
        method: 'PATCH',
        headers: {
          ...(token ? { cookie: `adminAccessToken=${token}` } : {}),
          'content-type': 'application/json',
        },
        body: JSON.stringify(body),
      }),
    ),
  );
}

const VALID_PATCH = {
  cnpj: '12.345.678/0001-90',
  razaoSocial: 'Essência Cósmica LTDA',
  inscricaoEstadual: 'ISENTO',
  regimeTributario: 3,
  logradouro: 'Rua das Estrelas',
  numero: '123',
  bairro: 'Centro',
  municipio: 'São Paulo',
  cep: '01001000',
  uf: 'SP',
  superFreteFromCep: '01001000',
  superFretePlatformName: 'Essência Cósmica',
  superFreteContactEmail: 'contato@essenciacosmica.com',
  defaultServiceIds: '1,2,17',
};

describe('GET /api/admin/config (DB integration)', () => {
  it('seeds the singleton with defaults on first read and returns it', async () => {
    const token = await adminToken();
    const res = await get(token);
    expect(res.status).toBe(200);

    const { data } = await res.json();
    expect(data.id).toBe('store');
    expect(data.cnpj).toBe('');
    expect(data.adminNotificationEmail).toBeNull();
  });

  it('never returns a token or secret', async () => {
    const token = await adminToken();
    const { data } = await get(token).then((r) => r.json());
    const serialized = JSON.stringify(data).toLowerCase();
    expect(serialized).not.toContain('token');
    expect(serialized).not.toContain('secret');
  });

  it('rejects a non-admin / unauthenticated request', async () => {
    const res = await get(undefined);
    expect(res.status).toBe(401);
  });
});

const ENVIRONMENT_SELECTORS = ['nfeAmbiente', 'superFreteEnvironment', 'focusNfeEnvironment'] as const;

describe('environment selectors are not configurable (environment-tiers)', () => {
  it('GET never returns an environment selector', async () => {
    const token = await adminToken();
    const { data } = await get(token).then((r) => r.json());
    for (const field of ENVIRONMENT_SELECTORS) expect(data).not.toHaveProperty(field);
  });

  it.each([
    ['nfeAmbiente', 'producao'],
    ['superFreteEnvironment', 'production'],
    ['focusNfeEnvironment', 'producao'],
  ])('PATCH carrying %s is rejected with 400 and changes nothing', async (field, value) => {
    const token = await adminToken();
    await get(token); // seed the singleton

    const res = await patch(token, { [field]: value, uf: 'RJ' });
    expect(res.status).toBe(400);

    const { data } = await get(token).then((r) => r.json());
    expect(data.uf).toBe('');
  });
});

describe('environment fallbacks (store-config)', () => {
  afterEach(() => {
    delete process.env.STORE_INSCRICAO_ESTADUAL;
  });

  it('GET returns the stored (blank) value, not the environment fallback', async () => {
    process.env.STORE_INSCRICAO_ESTADUAL = '999888777';
    const token = await adminToken();

    const { data } = await get(token).then((r) => r.json());

    expect(data.inscricaoEstadual).toBe('');
  });
});

describe('PATCH /api/admin/config (DB integration)', () => {
  it('applies a valid partial update and only changes those fields', async () => {
    const token = await adminToken();
    await get(token); // seed the singleton

    const res = await patch(token, { superFreteFromCep: '04567000', uf: 'RJ' });
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.superFreteFromCep).toBe('04567000');
    expect(data.uf).toBe('RJ');
    // Untouched fields keep their previous (default) values.
    expect(data.cnpj).toBe('');
    expect(data.defaultServiceIds).toBe('1,2');
  });

  it('persists every field from a full valid update', async () => {
    const token = await adminToken();
    const res = await patch(token, VALID_PATCH);
    expect(res.status).toBe(200);
    const { data } = await res.json();
    for (const [key, value] of Object.entries(VALID_PATCH)) {
      expect(data[key]).toBe(value);
    }
  });

  it('rejects an out-of-range regimeTributario with 400 and does not change the row', async () => {
    const token = await adminToken();
    await get(token);

    const res = await patch(token, { regimeTributario: 9 });
    expect(res.status).toBe(400);

    const { data } = await get(token).then((r) => r.json());
    expect(data.regimeTributario).toBe(1);
  });

  it('rejects a malformed cep with 400', async () => {
    const token = await adminToken();
    const res = await patch(token, { cep: '123' });
    expect(res.status).toBe(400);
  });

  it('rejects a non-numeric defaultServiceIds with 400', async () => {
    const token = await adminToken();
    const res = await patch(token, { defaultServiceIds: '1,abc,17' });
    expect(res.status).toBe(400);
  });

  it('rejects an unauthenticated / non-admin request', async () => {
    const res = await patch(undefined, { uf: 'SP' });
    expect(res.status).toBe(401);
  });

  it('accepts a valid adminNotificationEmail and persists it', async () => {
    const token = await adminToken();
    const res = await patch(token, { adminNotificationEmail: 'admin@essenciacosmica.com' });
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.adminNotificationEmail).toBe('admin@essenciacosmica.com');
  });

  it('accepts explicitly clearing adminNotificationEmail back to null', async () => {
    const token = await adminToken();
    await patch(token, { adminNotificationEmail: 'admin@essenciacosmica.com' });
    const res = await patch(token, { adminNotificationEmail: null });
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.adminNotificationEmail).toBeNull();
  });

  it('rejects an invalid adminNotificationEmail with 400', async () => {
    const token = await adminToken();
    const res = await patch(token, { adminNotificationEmail: 'not-an-email' });
    expect(res.status).toBe(400);
  });

  it('accepts valid social URLs and contactEmail, and allows clearing them to null', async () => {
    const token = await adminToken();
    
    // Set valid fields
    const res = await patch(token, { 
      whatsappUrl: 'https://wa.me/5511999999999',
      instagramUrl: 'https://instagram.com/essenciacosmica',
      tiktokUrl: 'https://tiktok.com/@essenciacosmica',
      contactEmail: 'contato@lojaessenciacosmica.com.br'
    });
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.whatsappUrl).toBe('https://wa.me/5511999999999');
    
    // Clear to null
    const resClear = await patch(token, {
      whatsappUrl: null,
      instagramUrl: null,
      tiktokUrl: null,
      contactEmail: null
    });
    expect(resClear.status).toBe(200);
    const { data: dataClear } = await resClear.json();
    expect(dataClear.whatsappUrl).toBeNull();
    expect(dataClear.instagramUrl).toBeNull();
  });

  it('rejects malformed social URLs and contactEmail with 400', async () => {
    const token = await adminToken();
    
    const resWhatsapp = await patch(token, { whatsappUrl: 'not-a-url' });
    expect(resWhatsapp.status).toBe(400);

    const resInstagram = await patch(token, { instagramUrl: 'not-a-url' });
    expect(resInstagram.status).toBe(400);

    const resTiktok = await patch(token, { tiktokUrl: 'not-a-url' });
    expect(resTiktok.status).toBe(400);

    const resEmail = await patch(token, { contactEmail: 'not-an-email' });
    expect(resEmail.status).toBe(400);
  });
});
