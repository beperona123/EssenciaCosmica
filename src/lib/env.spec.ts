import { readFileSync } from 'fs';
import { join } from 'path';
import { InfrastructureError } from './errors';
import {
  APP_TIERS,
  getTier,
  isMockEnabled,
  isOfflineDemoEnabled,
  isSandboxTier,
  listActiveMocks,
  mockOtp,
  parseEnv,
  pixExpiresInSeconds,
  publicAppUrl,
} from './env';

/** A complete, valid set of provider settings every non-test tier requires. */
const PROVIDERS = {
  DATABASE_URL: 'postgresql://u:p@db:5432/x',
  REDIS_URL: 'redis://redis:6379',
  JWT_SECRET: 'jwt-secret-value-at-least-32-bytes-long',
  NEXT_PUBLIC_APP_URL: 'https://essencia.example',
  ABACATEPAY_API_KEY: 'abc_live_key_for_tier_tests',
  SUPERFRETE_TOKEN: 'sf-token',
  DADOSJAH_EMAIL: 'fiscal@example.com',
  DADOSJAH_PASSWORD: 'dj-pass',
  S3_BUCKET: 'bucket',
  S3_MEDIA_BUCKET: 'media-bucket',
  S3_REGION: 'us-east-1',
  R2_ACCESS_KEY_ID: 'key-id',
  R2_SECRET_ACCESS_KEY: 'secret',
  BREVO_API_KEY: 'brevo',
  BREVO_SMTP_USER: 'smtp-user@smtp-brevo.com',
  BREVO_SMTP_KEY: 'smtp-key',
  GOOGLE_CLIENT_ID: 'google-id',
  GOOGLE_CLIENT_SECRET: 'google-secret',
  CRON_SECRET: 'cron-secret-value-at-least-32-chars-long',
};

const WEBHOOK_SECRETS = {
  ABACATEPAY_WEBHOOK_SECRET: 'abacate-webhook-secret-32-chars-minimum',
  SUPERFRETE_WEBHOOK_SECRET: 'superfrete-webhook-secret-32-chars-min',
  ORIGIN_VERIFY_SECRET: 'origin-verify-secret-32-chars-minimum1',
  FISCAL_DOCS_ENCRYPTION_KEYS: 'v1:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
};

const FULL = { ...PROVIDERS, ...WEBHOOK_SECRETS };

function messageOf(fn: () => unknown): string {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(InfrastructureError);
    return (error as Error).message;
  }
  throw new Error('expected parseEnv to throw');
}

describe('parseEnv — the environment tier', () => {
  it('stops startup when APP_ENV is missing, naming the setting', () => {
    const message = messageOf(() => parseEnv({ ...FULL }));
    expect(message).toContain('APP_ENV');
  });

  it('treats an empty APP_ENV as missing', () => {
    expect(messageOf(() => parseEnv({ ...FULL, APP_ENV: '' }))).toContain('APP_ENV');
  });

  it('stops startup on an unknown tier, listing the accepted values', () => {
    const message = messageOf(() => parseEnv({ ...FULL, APP_ENV: 'development' }));
    for (const tier of APP_TIERS) expect(message).toContain(tier);
  });

  it.each(APP_TIERS)('accepts tier %s with its full configuration', (tier) => {
    expect(parseEnv({ ...FULL, APP_ENV: tier }).APP_ENV).toBe(tier);
  });
});

describe('parseEnv — per-tier required settings', () => {
  it.each([
    ['staging', 'ABACATEPAY_WEBHOOK_SECRET'],
    ['staging', 'SUPERFRETE_WEBHOOK_SECRET'],
    ['dev', 'ABACATEPAY_WEBHOOK_SECRET'],
    ['dev', 'SUPERFRETE_WEBHOOK_SECRET'],
  ])('%s requires the webhook secret %s', (tier, name) => {
    const source: Record<string, string> = { ...FULL, APP_ENV: tier };
    delete source[name];
    expect(messageOf(() => parseEnv(source))).toContain(name);
  });

  it('production requires every webhook secret', () => {
    const source: Record<string, string> = { ...FULL, APP_ENV: 'production', SUPERFRETE_WEBHOOK_SECRET: '' };
    expect(messageOf(() => parseEnv(source))).toContain('SUPERFRETE_WEBHOOK_SECRET');
  });

  it.each(['staging', 'production', 'dev'])('%s requires every provider credential and the cron secret', (tier) => {
    for (const name of Object.keys(PROVIDERS)) {
      const source: Record<string, string> = { ...FULL, APP_ENV: tier };
      delete source[name];
      expect(messageOf(() => parseEnv(source))).toContain(name);
    }
  });

  it('names every missing setting at once', () => {
    const message = messageOf(() => parseEnv({ APP_ENV: 'production' }));
    expect(message).toContain('SUPERFRETE_TOKEN');
    expect(message).toContain('CRON_SECRET');
  });

  it.each(['SUPERFRETE_API_BASE', 'DADOSJAH_API_BASE'])('production rejects the %s override', (name) => {
    expect(messageOf(() => parseEnv({ ...FULL, APP_ENV: 'production', [name]: 'https://x.example.com' }))).toContain(
      name,
    );
  });

  it('accepts S3_ENDPOINT in dev (local http) and https S3_ENDPOINT with S3_REGION=auto in staging/production, while refusing plain-http or test endpoints', () => {
    expect(parseEnv({ ...FULL, APP_ENV: 'dev', S3_ENDPOINT: 'http://localhost:9000' }).APP_ENV).toBe('dev');
    expect(
      parseEnv({
        ...FULL,
        APP_ENV: 'staging',
        S3_REGION: 'auto',
        S3_ENDPOINT: 'https://acc123.r2.cloudflarestorage.com',
      }).APP_ENV,
    ).toBe('staging');
    expect(
      parseEnv({
        ...FULL,
        APP_ENV: 'production',
        S3_REGION: 'auto',
        S3_ENDPOINT: 'https://acc123.r2.cloudflarestorage.com',
      }).APP_ENV,
    ).toBe('production');

    for (const tier of ['staging', 'production'] as const) {
      for (const bad of ['http://localhost:9000', 'http://acc123.r2.cloudflarestorage.com', 'https://localhost:9000']) {
        expect(messageOf(() => parseEnv({ ...FULL, APP_ENV: tier, S3_ENDPOINT: bad }))).toContain('S3_ENDPOINT');
      }
    }
    expect(
      messageOf(() => parseEnv({ ...FULL, APP_ENV: 'test', S3_ENDPOINT: 'https://acc123.r2.cloudflarestorage.com' })),
    ).toContain('S3_ENDPOINT');
  });

  it.each(APP_TIERS)('treats R2_TOKEN as optional in %s and never requires it for boot', (tier) => {
    expect(parseEnv({ ...FULL, APP_ENV: tier }).APP_ENV).toBe(tier);
    expect(parseEnv({ ...FULL, APP_ENV: tier, R2_TOKEN: '' }).APP_ENV).toBe(tier);
    expect(parseEnv({ ...FULL, APP_ENV: tier, R2_TOKEN: 'cf-r2-api-token' }).APP_ENV).toBe(tier);
  });

  it('test only requires the core settings', () => {
    const { DATABASE_URL, REDIS_URL, JWT_SECRET, NEXT_PUBLIC_APP_URL } = PROVIDERS;
    expect(parseEnv({ DATABASE_URL, REDIS_URL, JWT_SECRET, NEXT_PUBLIC_APP_URL, APP_ENV: 'test' }).APP_ENV).toBe('test');
  });

  it('requires ORIGIN_VERIFY_SECRET in staging and production, while keeping it optional in dev and test', () => {
    const { ORIGIN_VERIFY_SECRET: _unused, ...withoutOrigin } = FULL;
    expect(messageOf(() => parseEnv({ ...withoutOrigin, APP_ENV: 'staging' }))).toContain('ORIGIN_VERIFY_SECRET');
    expect(messageOf(() => parseEnv({ ...withoutOrigin, APP_ENV: 'production' }))).toContain('ORIGIN_VERIFY_SECRET');
    expect(() => parseEnv({ ...withoutOrigin, APP_ENV: 'dev' })).not.toThrow();
    expect(() => parseEnv({ DATABASE_URL: 'x', REDIS_URL: 'r', JWT_SECRET: 'j', NEXT_PUBLIC_APP_URL: 'http://localhost:3000', APP_ENV: 'test' })).not.toThrow();
  });

  it('requires FISCAL_DOCS_ENCRYPTION_KEYS in staging and production, while keeping it optional in dev and test', () => {
    const { FISCAL_DOCS_ENCRYPTION_KEYS: _unused, ...withoutFiscalKeys } = FULL;
    expect(messageOf(() => parseEnv({ ...withoutFiscalKeys, APP_ENV: 'staging' }))).toContain('FISCAL_DOCS_ENCRYPTION_KEYS');
    expect(messageOf(() => parseEnv({ ...withoutFiscalKeys, APP_ENV: 'production' }))).toContain('FISCAL_DOCS_ENCRYPTION_KEYS');
    expect(() => parseEnv({ ...withoutFiscalKeys, APP_ENV: 'dev' })).not.toThrow();
    expect(() => parseEnv({ DATABASE_URL: 'x', REDIS_URL: 'r', JWT_SECRET: 'j', NEXT_PUBLIC_APP_URL: 'http://localhost:3000', APP_ENV: 'test' })).not.toThrow();
  });

  it('rejects placeholders, abc_dev_ AbacatePay keys, short secrets, REMOTE_PREVIEW_*, and loopback-only ADMIN_IP_ALLOWLIST in production', () => {
    expect(messageOf(() => parseEnv({ ...FULL, APP_ENV: 'production', BREVO_API_KEY: 'changeme' }))).toContain('BREVO_API_KEY');
    expect(messageOf(() => parseEnv({ ...FULL, APP_ENV: 'production', ABACATEPAY_API_KEY: 'abc_dev_123456' }))).toContain('ABACATEPAY_API_KEY');
    expect(messageOf(() => parseEnv({ ...FULL, APP_ENV: 'production', JWT_SECRET: 'too-short' }))).toContain('JWT_SECRET');
    expect(messageOf(() => parseEnv({ ...FULL, APP_ENV: 'staging', CRON_SECRET: 'short' }))).toContain('CRON_SECRET');
    expect(messageOf(() => parseEnv({ ...FULL, APP_ENV: 'production', REMOTE_PREVIEW_MODE: '1' }))).toContain('REMOTE_PREVIEW_MODE');
    expect(messageOf(() => parseEnv({ ...FULL, APP_ENV: 'production', ADMIN_IP_ALLOWLIST: '127.0.0.1, ::1' }))).toContain('ADMIN_IP_ALLOWLIST');
    expect(messageOf(() => parseEnv({ ...FULL, APP_ENV: 'production', ADMIN_IP_ALLOWLIST: '127.0.0.0/8, ::1/128' }))).toContain('ADMIN_IP_ALLOWLIST');
  });
});

describe('parseEnv — ADMIN_IP_ALLOWLIST CIDR entries (admin-allowlist-cidr)', () => {
  it.each(['2804:1b3::/12', '10.0.0.0/4', '2804:1b3::/abc', 'not-an-ip/24'])(
    'production refuses a CIDR entry the allowlist would silently skip (%s)',
    (entry) => {
      expect(messageOf(() => parseEnv({ ...FULL, APP_ENV: 'production', ADMIN_IP_ALLOWLIST: `203.0.113.7, ${entry}` }))).toContain(
        'ADMIN_IP_ALLOWLIST',
      );
    },
  );

  it('production accepts well-formed CIDR entries', () => {
    expect(() => parseEnv({ ...FULL, APP_ENV: 'production', ADMIN_IP_ALLOWLIST: '2804:1b3::/32, 203.0.113.0/24' })).not.toThrow();
  });
});

/** Every non-empty `KEY="value"` of `.env.example` whose name looks like a secret, read at test time. */
function exampleSecretValues(): Array<[string, string]> {
  const text = readFileSync(join(process.cwd(), '.env.example'), 'utf8');
  const found: Array<[string, string]> = [];
  for (const line of text.split('\n')) {
    const match = /^([A-Z0-9_]+)=(?:"([^"]*)"|'([^']*)'|(\S*))\s*(?:#.*)?$/.exec(line);
    if (!match) continue;
    const [, name, a, b, c] = match;
    const value = a ?? b ?? c ?? '';
    // `*_ID` settings (R2_ACCESS_KEY_ID) are identifiers, not secrets.
    const isSecret = /(SECRET|PASSWORD|TOKEN|KEYS?)(_|$)/.test(name) && !name.endsWith('_ID');
    if (value !== '' && !name.startsWith('NEXT_PUBLIC_') && isSecret) {
      found.push([name, value]);
    }
  }
  return found;
}

describe('parseEnv — placeholder secrets (fix-env-secret-hardening)', () => {
  it('finds the example secrets this test is meant to cover', () => {
    const names = exampleSecretValues().map(([name]) => name);
    expect(names).toEqual(expect.arrayContaining(['JWT_SECRET', 'CRON_SECRET']));
  });

  it.each(['staging', 'production'] as const)('%s refuses every secret value shipped in .env.example', (tier) => {
    for (const [name, value] of exampleSecretValues()) {
      expect(messageOf(() => parseEnv({ ...FULL, APP_ENV: tier, [name]: value }))).toContain(name);
    }
  });

  it.each(['change-me', 'changeme', 'replace-me', 'replace_me', 'placeholder', 'example', 'your-', 'your_', 'xxx', 'dummy', 'dev-secret'])(
    'refuses a long secret that contains the marker "%s" anywhere, in any case',
    (marker) => {
      const value = `a1B2c3D4e5F6g7H8-${marker.toUpperCase()}-i9J0k1L2m3N4o5P6`;
      expect(messageOf(() => parseEnv({ ...FULL, APP_ENV: 'production', JWT_SECRET: value }))).toContain('JWT_SECRET');
      expect(messageOf(() => parseEnv({ ...FULL, APP_ENV: 'staging', CRON_SECRET: value }))).toContain('CRON_SECRET');
    },
  );

  it('accepts a real random secret and leaves URLs and e-mails that contain "example" alone', () => {
    const random = 'q8Vn2LkP0sTz7YwRb4HdXc1MuJe6AaGf9NoSi3KtBvE5';
    expect(() => parseEnv({ ...FULL, APP_ENV: 'production', JWT_SECRET: random, CRON_SECRET: random })).not.toThrow();
  });

  it.each(['dev', 'test'] as const)('%s keeps accepting the example secrets', (tier) => {
    for (const [name, value] of exampleSecretValues()) {
      expect(() => parseEnv({ ...FULL, APP_ENV: tier, [name]: value })).not.toThrow();
    }
  });
});

describe('parseEnv — the public app URL is required in every tier', () => {
  it.each(APP_TIERS)('%s stops startup without NEXT_PUBLIC_APP_URL, naming it', (tier) => {
    const source: Record<string, string> = { ...FULL, APP_ENV: tier };
    delete source.NEXT_PUBLIC_APP_URL;
    expect(messageOf(() => parseEnv(source))).toContain('NEXT_PUBLIC_APP_URL');
    expect(messageOf(() => parseEnv({ ...source, NEXT_PUBLIC_APP_URL: '  ' }))).toContain('NEXT_PUBLIC_APP_URL');
  });

  it.each(APP_TIERS)('%s rejects a value that is not a URL', (tier) => {
    expect(messageOf(() => parseEnv({ ...FULL, APP_ENV: tier, NEXT_PUBLIC_APP_URL: 'essencia.example' }))).toContain(
      'NEXT_PUBLIC_APP_URL',
    );
  });

  it.each(['staging', 'production'])('%s rejects a localhost or non-https value', (tier) => {
    for (const value of ['http://localhost:3000', 'https://localhost', 'https://127.0.0.1:3000', 'http://essencia.example']) {
      expect(messageOf(() => parseEnv({ ...FULL, APP_ENV: tier, NEXT_PUBLIC_APP_URL: value }))).toContain(
        'NEXT_PUBLIC_APP_URL',
      );
    }
  });

  it.each(['dev', 'test'])('%s accepts a local value', (tier) => {
    expect(parseEnv({ ...FULL, APP_ENV: tier, NEXT_PUBLIC_APP_URL: 'http://localhost:3000' }).APP_ENV).toBe(tier);
  });
});

describe('publicAppUrl', () => {
  const ORIGINAL = process.env.NEXT_PUBLIC_APP_URL;
  afterEach(() => {
    if (ORIGINAL === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
    else process.env.NEXT_PUBLIC_APP_URL = ORIGINAL;
  });

  it('returns the configured URL without a trailing slash', () => {
    process.env.NEXT_PUBLIC_APP_URL = 'https://essencia.example/';
    expect(publicAppUrl()).toBe('https://essencia.example');
  });

  it('fails closed instead of guessing localhost when unset or blank', () => {
    delete process.env.NEXT_PUBLIC_APP_URL;
    expect(() => publicAppUrl()).toThrow(InfrastructureError);
    process.env.NEXT_PUBLIC_APP_URL = ' ';
    expect(() => publicAppUrl()).toThrow(/NEXT_PUBLIC_APP_URL/);
  });
});

describe('parseEnv — mocks are confined to the test tier', () => {
  it.each(['MOCK_ABACATEPAY', 'MOCK_SUPERFRETE', 'MOCK_DADOSJAH', 'MOCK_S3', 'MOCK_OTP', 'MOCK_GOOGLE_AUTH'])(
    'a mock flag in dev stops startup, naming %s',
    (name) => {
      expect(messageOf(() => parseEnv({ ...FULL, APP_ENV: 'dev', [name]: '1' }))).toContain(name);
    },
  );

  it.each(['staging', 'production'])('a mock flag in %s stops startup', (tier) => {
    expect(messageOf(() => parseEnv({ ...FULL, APP_ENV: tier, MOCK_SUPERFRETE: '1' }))).toContain('MOCK_SUPERFRETE');
  });

  it('rejects any MOCK_* flag, not only the known ones', () => {
    expect(messageOf(() => parseEnv({ ...FULL, APP_ENV: 'production', MOCK_NEW_PROVIDER: 'true' }))).toContain(
      'MOCK_NEW_PROVIDER',
    );
  });

  it('an empty MOCK_* value counts as unset', () => {
    expect(parseEnv({ ...FULL, APP_ENV: 'dev', MOCK_OTP: '' }).APP_ENV).toBe('dev');
  });

  it('mocks run in test', () => {
    const source = { ...FULL, APP_ENV: 'test', MOCK_ABACATEPAY: '1', MOCK_S3: '1', MOCK_OTP: '123456' };
    expect(parseEnv(source).APP_ENV).toBe('test');
  });
});

describe('isMockEnabled / mockOtp — runtime gate shared by every provider mock', () => {
  const ORIGINAL = { ...process.env };
  afterEach(() => {
    process.env = { ...ORIGINAL };
  });

  it('is on only in the test tier with a non-blank value', () => {
    process.env.APP_ENV = 'test';
    process.env.MOCK_S3 = '1';
    expect(isMockEnabled('MOCK_S3')).toBe(true);
  });

  it('treats a whitespace-only value as off, exactly like the boot check', () => {
    process.env.APP_ENV = 'test';
    process.env.MOCK_S3 = '  ';
    expect(isMockEnabled('MOCK_S3')).toBe(false);
  });

  it.each(['dev', 'staging', 'production'])('is always off with APP_ENV=%s, even when set', (tier) => {
    process.env.APP_ENV = tier;
    process.env.MOCK_ABACATEPAY = '1';
    expect(isMockEnabled('MOCK_ABACATEPAY')).toBe(false);
  });

  it('is off (fail closed) when the tier is missing', () => {
    delete process.env.APP_ENV;
    process.env.MOCK_S3 = '1';
    expect(isMockEnabled('MOCK_S3')).toBe(false);
  });

  it('mockOtp() returns the trimmed code only in the test tier', () => {
    process.env.MOCK_OTP = ' 123456 ';
    process.env.APP_ENV = 'test';
    expect(mockOtp()).toBe('123456');
    process.env.APP_ENV = 'production';
    expect(mockOtp()).toBeUndefined();
  });
});

describe('parseEnv — store-config env fallbacks are format-checked at boot', () => {
  it.each([
    ['STORE_CNPJ', '11.222.333/0001-81'],
    ['STORE_CEP', '01310-100'],
    ['SUPERFRETE_FROM_CEP', '1310100'],
    ['STORE_UF', 'sp'],
    ['STORE_MUNICIPIO_IBGE', '355030'],
    ['SUPERFRETE_CONTACT_EMAIL', 'not-an-email'],
  ])('rejects a malformed %s (%s), naming it', (name, value) => {
    expect(messageOf(() => parseEnv({ ...FULL, APP_ENV: 'dev', [name]: value }))).toContain(name);
  });

  it('accepts well-formed fallback values', () => {
    const source = {
      ...FULL,
      APP_ENV: 'staging',
      STORE_CNPJ: '11222333000181',
      STORE_CEP: '01310100',
      SUPERFRETE_FROM_CEP: '01553020',
      STORE_UF: 'SP',
      STORE_MUNICIPIO_IBGE: '3550308',
      SUPERFRETE_CONTACT_EMAIL: 'ops@example.com',
    };
    expect(parseEnv(source).APP_ENV).toBe('staging');
  });
});

describe('parseEnv — SUPERFRETE_API_BASE can never reach the paid host outside production', () => {
  it.each(['dev', 'test', 'staging'])('%s rejects an override pointing at api.superfrete.com', (tier) => {
    const source = { ...FULL, APP_ENV: tier, SUPERFRETE_API_BASE: 'https://api.superfrete.com/api/v0' };
    expect(messageOf(() => parseEnv(source))).toContain('SUPERFRETE_API_BASE');
  });

  it('accepts the sandbox host as an override', () => {
    const source = { ...FULL, APP_ENV: 'staging', SUPERFRETE_API_BASE: 'https://sandbox.superfrete.com/api/v0' };
    expect(parseEnv(source).APP_ENV).toBe('staging');
  });
});

describe('getTier / isSandboxTier', () => {
  const ORIGINAL = { APP_ENV: process.env.APP_ENV, NODE_ENV: process.env.NODE_ENV };
  const setEnv = (name: 'APP_ENV' | 'NODE_ENV', value: string | undefined) => {
    const env = process.env as Record<string, string | undefined>;
    if (value === undefined) delete env[name];
    else env[name] = value;
  };

  afterEach(() => {
    setEnv('APP_ENV', ORIGINAL.APP_ENV);
    setEnv('NODE_ENV', ORIGINAL.NODE_ENV);
  });

  it('a production build (NODE_ENV=production) runs as staging when APP_ENV=staging', () => {
    setEnv('NODE_ENV', 'production');
    setEnv('APP_ENV', 'staging');
    expect(getTier()).toBe('staging');
    expect(isSandboxTier()).toBe(true);
  });

  it.each([
    ['dev', true],
    ['test', true],
    ['staging', true],
    ['production', false],
  ])('isSandboxTier() for %s is %s', (tier, expected) => {
    setEnv('APP_ENV', tier);
    expect(isSandboxTier()).toBe(expected);
  });

  it('getTier() fails closed on an invalid tier', () => {
    setEnv('APP_ENV', 'prod');
    expect(() => getTier()).toThrow(InfrastructureError);
  });
});

describe('parseEnv — PIX_EXPIRES_IN_SECONDS (pix-payment-expiry "15 minutes by default")', () => {
  it.each(['0', '-1', '1.5', '3601', 'abc'])('rejects %s, naming the setting', (value) => {
    const source = { ...FULL, APP_ENV: 'dev', PIX_EXPIRES_IN_SECONDS: value };
    expect(messageOf(() => parseEnv(source))).toContain('PIX_EXPIRES_IN_SECONDS');
  });

  it.each(['dev', 'test', 'staging', 'production'])('%s accepts a valid override and an unset value', (tier) => {
    expect(() => parseEnv({ ...FULL, APP_ENV: tier, PIX_EXPIRES_IN_SECONDS: '60' })).not.toThrow();
    expect(() => parseEnv({ ...FULL, APP_ENV: tier })).not.toThrow();
  });
});

describe('pixExpiresInSeconds', () => {
  const ORIGINAL = { ...process.env };
  afterEach(() => {
    process.env = { ...ORIGINAL };
  });

  it('defaults to 900 seconds (15 minutes) when unset or blank', () => {
    delete process.env.PIX_EXPIRES_IN_SECONDS;
    expect(pixExpiresInSeconds()).toBe(900);
    process.env.PIX_EXPIRES_IN_SECONDS = '';
    expect(pixExpiresInSeconds()).toBe(900);
  });

  it('uses a valid override', () => {
    process.env.PIX_EXPIRES_IN_SECONDS = '60';
    expect(pixExpiresInSeconds()).toBe(60);
  });
});

describe('parseEnv — SENTRY_DSN (error-monitoring "Only production and staging report")', () => {
  const DSN = 'https://abc123@o1.ingest.sentry.io/42';

  it.each(['staging', 'production'])('%s accepts a DSN and also runs without one', (tier) => {
    expect(parseEnv({ ...FULL, APP_ENV: tier, SENTRY_DSN: DSN }).APP_ENV).toBe(tier);
    expect(() => parseEnv({ ...FULL, APP_ENV: tier })).not.toThrow();
    expect(() => parseEnv({ ...FULL, APP_ENV: tier, SENTRY_DSN: '' })).not.toThrow();
  });

  it.each(['dev', 'test'])('%s refuses a DSN at startup, naming the setting but not its value', (tier) => {
    const message = messageOf(() => parseEnv({ ...FULL, APP_ENV: tier, SENTRY_DSN: DSN }));
    expect(message).toContain('SENTRY_DSN');
    expect(message).not.toContain('abc123');
  });

  it.each(['dev', 'test'])('%s accepts a blank or missing DSN', (tier) => {
    expect(() => parseEnv({ ...FULL, APP_ENV: tier, SENTRY_DSN: '' })).not.toThrow();
    expect(() => parseEnv({ ...FULL, APP_ENV: tier })).not.toThrow();
  });
});

describe('parseEnv & isMockEnabled — OFFLINE_DEMO=1 (dev offline demo mode)', () => {
  const MINIMAL_CORE = {
    DATABASE_URL: 'postgresql://u:p@db:5432/x',
    REDIS_URL: 'redis://redis:6379',
    JWT_SECRET: 'dev-demo-local-jwt-secret-only',
    NEXT_PUBLIC_APP_URL: 'http://localhost:3000',
  };

  const ORIGINAL = { ...process.env };
  afterEach(() => {
    process.env = { ...ORIGINAL };
  });

  it('dev with OFFLINE_DEMO=1 and MOCK_* succeeds without external provider credentials', () => {
    const source = {
      ...MINIMAL_CORE,
      APP_ENV: 'dev',
      OFFLINE_DEMO: '1',
      MOCK_ABACATEPAY: '1',
      MOCK_SUPERFRETE: '1',
      MOCK_DADOSJAH: '1',
      MOCK_S3: '1',
      MOCK_OTP: '123456',
      MOCK_GOOGLE_AUTH: '1',
    };
    expect(parseEnv(source).APP_ENV).toBe('dev');
  });

  it('dev with MOCK_* and no OFFLINE_DEMO=1 still fails startup naming the mock', () => {
    expect(messageOf(() => parseEnv({ ...FULL, APP_ENV: 'dev', MOCK_ABACATEPAY: '1' }))).toContain('MOCK_ABACATEPAY');
    expect(messageOf(() => parseEnv({ ...FULL, APP_ENV: 'dev', OFFLINE_DEMO: '', MOCK_ABACATEPAY: '1' }))).toContain(
      'MOCK_ABACATEPAY',
    );
  });

  it.each(['0', 'true', 'yes'])('dev rejects invalid OFFLINE_DEMO=%s naming OFFLINE_DEMO', (bad) => {
    expect(messageOf(() => parseEnv({ ...FULL, APP_ENV: 'dev', OFFLINE_DEMO: bad }))).toContain('OFFLINE_DEMO');
  });

  it.each(['staging', 'production'])('%s refuses OFFLINE_DEMO=1 even with full credentials and no mocks', (tier) => {
    const message = messageOf(() => parseEnv({ ...FULL, APP_ENV: tier, OFFLINE_DEMO: '1' }));
    expect(message).toContain('OFFLINE_DEMO');
  });

  it('test tier refuses OFFLINE_DEMO=1 naming OFFLINE_DEMO', () => {
    expect(messageOf(() => parseEnv({ ...MINIMAL_CORE, APP_ENV: 'test', OFFLINE_DEMO: '1' }))).toContain('OFFLINE_DEMO');
  });

  it('isOfflineDemoEnabled and isMockEnabled allow mocks in dev only when OFFLINE_DEMO=1', () => {
    process.env.APP_ENV = 'dev';
    process.env.OFFLINE_DEMO = '1';
    process.env.MOCK_ABACATEPAY = '1';
    process.env.MOCK_OTP = ' 123456 ';
    expect(isOfflineDemoEnabled()).toBe(true);
    expect(isMockEnabled('MOCK_ABACATEPAY')).toBe(true);
    expect(mockOtp()).toBe('123456');

    delete process.env.OFFLINE_DEMO;
    expect(isOfflineDemoEnabled()).toBe(false);
    expect(isMockEnabled('MOCK_ABACATEPAY')).toBe(false);
    expect(mockOtp()).toBeUndefined();

    process.env.APP_ENV = 'production';
    process.env.OFFLINE_DEMO = '1';
    expect(isOfflineDemoEnabled()).toBe(false);
    expect(isMockEnabled('MOCK_ABACATEPAY')).toBe(false);
  });

  it('listActiveMocks returns sorted active MOCK_* variable names', () => {
    expect(
      listActiveMocks({
        APP_ENV: 'dev',
        OFFLINE_DEMO: '1',
        MOCK_S3: '1',
        MOCK_ABACATEPAY: '1',
        MOCK_OTP: '123456',
        MOCK_CEP_LOOKUP: '   ',
        MOCK_EMPTY: '',
      }),
    ).toEqual(['MOCK_ABACATEPAY', 'MOCK_OTP', 'MOCK_S3']);
  });

  it('.env.demo.example parses cleanly in dev and fails in staging/production', () => {
    const raw = readFileSync(join(process.cwd(), '.env.demo.example'), 'utf8');
    const demoEnv: Record<string, string> = {};
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      const value = trimmed.slice(eq + 1).trim().replace(/^"(.*)"$/, '$1');
      demoEnv[key] = value;
    }

    expect(parseEnv(demoEnv).APP_ENV).toBe('dev');
    expect(messageOf(() => parseEnv({ ...demoEnv, APP_ENV: 'staging' }))).toContain('OFFLINE_DEMO');
    expect(messageOf(() => parseEnv({ ...demoEnv, APP_ENV: 'production' }))).toContain('OFFLINE_DEMO');
  });
});
