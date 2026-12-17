import { z } from 'zod';
import { InfrastructureError } from './errors';
import { APP_TIERS, type AppTier } from './tiers';
import { isValidAllowlistCidr } from './adminIpAllowlist';

export { APP_TIERS, type AppTier };

// Trata strings vazias como não definidas porque arquivos .env costumam gravar KEY=""
const blankAsUnset = (value: unknown) => (typeof value === 'string' && value.trim() === '' ? undefined : value);

const required = z.preprocess(blankAsUnset, z.string({ error: 'obrigatório' }));
const optional = z.preprocess(blankAsUnset, z.string().optional());
const forbidden = (reason: string) => z.preprocess(blankAsUnset, z.undefined({ error: reason }));

const tierSchema = z.preprocess(
  blankAsUnset,
  z.enum(APP_TIERS, { error: `obrigatório; valores aceitos: ${APP_TIERS.join(', ')}` }),
);

const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]', '0.0.0.0']);

const appUrl = z.preprocess(
  blankAsUnset,
  z.url({ protocol: /^https?$/, error: 'obrigatório; URL absoluta (ex: https://lojaessenciacosmica.com.br)' }),
);

// Staging e produção enviam e-mails reais, então a URL precisa ser pública em HTTPS
const publicAppUrlSetting = appUrl.refine((value) => {
  // Zod roda o refine mesmo após z.url() falhar, então evita duplicar o erro
  if (!URL.canParse(value)) return true;
  const url = new URL(value);
  return url.protocol === 'https:' && !LOCAL_HOSTNAMES.has(url.hostname);
}, 'precisa ser uma URL https pública, não localhost');

const core = {
  DATABASE_URL: required,
  REDIS_URL: required,
  JWT_SECRET: required,
  NEXT_PUBLIC_APP_URL: appUrl,
};

const publicCore = { ...core, NEXT_PUBLIC_APP_URL: publicAppUrlSetting };

const providers = {
  ABACATEPAY_API_KEY: required,
  SUPERFRETE_TOKEN: required,
  DADOSJAH_EMAIL: required,
  DADOSJAH_PASSWORD: required,
  S3_BUCKET: required,
  S3_MEDIA_BUCKET: required,
  S3_REGION: required,
  R2_ACCESS_KEY_ID: required,
  R2_SECRET_ACCESS_KEY: required,
  BREVO_API_KEY: required,
  BREVO_SMTP_USER: required,
  BREVO_SMTP_KEY: required,
  GOOGLE_CLIENT_ID: required,
  GOOGLE_CLIENT_SECRET: required,
  CRON_SECRET: required,
};

const webhookSecrets = {
  ABACATEPAY_WEBHOOK_SECRET: required,
  SUPERFRETE_WEBHOOK_SECRET: required,
};

// Valida no boot no mesmo formato exigido por SEFAZ/SuperFrete para falhar antes da emissão
const optionalMatching = (pattern: RegExp, message: string) =>
  z.preprocess(blankAsUnset, z.string().regex(pattern, message).optional());

const storeConfigFallbacks = {
  STORE_CNPJ: optionalMatching(/^\d{14}$/, '14 dígitos, sem pontuação'),
  STORE_CEP: optionalMatching(/^\d{8}$/, '8 dígitos, sem hífen'),
  SUPERFRETE_FROM_CEP: optionalMatching(/^\d{8}$/, '8 dígitos, sem hífen'),
  STORE_UF: optionalMatching(/^[A-Z]{2}$/, 'duas letras maiúsculas (ex: SP)'),
  STORE_MUNICIPIO_IBGE: optionalMatching(/^\d{7}$/, 'código IBGE de 7 dígitos'),
  SUPERFRETE_CONTACT_EMAIL: z.preprocess(blankAsUnset, z.email('e-mail inválido').optional()),
};

export const PIX_DEFAULT_EXPIRES_IN_SECONDS = 900;
const PIX_MAX_EXPIRES_IN_SECONDS = 3600;

const pixExpiry = {
  PIX_EXPIRES_IN_SECONDS: z.preprocess(
    blankAsUnset,
    z
      .string()
      .regex(/^\d+$/, `número inteiro de segundos, entre 1 e ${PIX_MAX_EXPIRES_IN_SECONDS}`)
      .refine(
        (value) => Number(value) >= 1 && Number(value) <= PIX_MAX_EXPIRES_IN_SECONDS,
        `número inteiro de segundos, entre 1 e ${PIX_MAX_EXPIRES_IN_SECONDS}`,
      )
      .optional(),
  ),
};

const S3_ENDPOINT_NOT_IN_TEST = 'não permitido em APP_ENV=test; testes usam MOCK_S3';
const SENTRY_DSN_ONLY_IN_PUBLIC_TIERS = 'não permitido em dev nem test; só staging e production reportam erros';
const API_BASE_NOT_IN_PRODUCTION = 'não permitido em produção; o endpoint vem do APP_ENV';
const OFFLINE_DEMO_ONLY_IN_DEV = 'não permitido fora de APP_ENV=dev; modo demo offline é exclusivo de dev';

const publicS3Endpoint = z.preprocess(
  blankAsUnset,
  z
    .url({ protocol: /^https$/, error: 'precisa ser uma URL https pública, não localhost' })
    .refine((value) => {
      if (!URL.canParse(value)) return true;
      const url = new URL(value);
      return url.protocol === 'https:' && !LOCAL_HOSTNAMES.has(url.hostname);
    }, 'precisa ser uma URL https pública, não localhost')
    .optional(),
);

const sandboxSuperFreteApiBase = z.preprocess(
  blankAsUnset,
  z
    .string()
    .refine((url) => !/^https?:\/\/api\.superfrete\.com/i.test(url), 'aponta para o host pago; só o sandbox é permitido fora de produção')
    .optional(),
);

const tierSchemas = {
  dev: z.object({
    APP_ENV: z.literal('dev'),
    ...core,
    ...storeConfigFallbacks,
    ...pixExpiry,
    ...providers,
    ...webhookSecrets,
    R2_TOKEN: optional,
    ORIGIN_VERIFY_SECRET: optional,
    FISCAL_DOCS_ENCRYPTION_KEYS: optional,
    S3_ENDPOINT: optional,
    SUPERFRETE_API_BASE: sandboxSuperFreteApiBase,
    DADOSJAH_API_BASE: optional,
    SENTRY_DSN: forbidden(SENTRY_DSN_ONLY_IN_PUBLIC_TIERS),
  }),
  test: z.object({
    APP_ENV: z.literal('test'),
    ...core,
    ...storeConfigFallbacks,
    ...pixExpiry,
    R2_TOKEN: optional,
    ORIGIN_VERIFY_SECRET: optional,
    FISCAL_DOCS_ENCRYPTION_KEYS: optional,
    S3_ENDPOINT: forbidden(S3_ENDPOINT_NOT_IN_TEST),
    SUPERFRETE_API_BASE: sandboxSuperFreteApiBase,
    DADOSJAH_API_BASE: optional,
    SENTRY_DSN: forbidden(SENTRY_DSN_ONLY_IN_PUBLIC_TIERS),
  }),
  staging: z.object({
    APP_ENV: z.literal('staging'),
    ...publicCore,
    ...storeConfigFallbacks,
    ...pixExpiry,
    ...providers,
    ...webhookSecrets,
    R2_TOKEN: optional,
    ORIGIN_VERIFY_SECRET: required,
    FISCAL_DOCS_ENCRYPTION_KEYS: required,
    S3_ENDPOINT: publicS3Endpoint,
    SUPERFRETE_API_BASE: sandboxSuperFreteApiBase,
    DADOSJAH_API_BASE: optional,
    SENTRY_DSN: optional,
  }),
  production: z.object({
    APP_ENV: z.literal('production'),
    ...publicCore,
    ...storeConfigFallbacks,
    ...pixExpiry,
    ...providers,
    ...webhookSecrets,
    R2_TOKEN: optional,
    ORIGIN_VERIFY_SECRET: required,
    FISCAL_DOCS_ENCRYPTION_KEYS: required,
    S3_ENDPOINT: publicS3Endpoint,
    SUPERFRETE_API_BASE: forbidden(API_BASE_NOT_IN_PRODUCTION),
    DADOSJAH_API_BASE: forbidden(API_BASE_NOT_IN_PRODUCTION),
    SENTRY_DSN: optional,
  }),
} satisfies Record<AppTier, z.ZodType>;

const optionalProviders = Object.fromEntries(
  Object.keys(providers).map((key) => [key, optional]),
) as Record<keyof typeof providers, typeof optional>;

const optionalWebhookSecrets = Object.fromEntries(
  Object.keys(webhookSecrets).map((key) => [key, optional]),
) as Record<keyof typeof webhookSecrets, typeof optional>;

const devOfflineDemoSchema = z.object({
  APP_ENV: z.literal('dev'),
  OFFLINE_DEMO: z.literal('1'),
  ...core,
  ...storeConfigFallbacks,
  ...pixExpiry,
  ...optionalProviders,
  ...optionalWebhookSecrets,
  R2_TOKEN: optional,
  ORIGIN_VERIFY_SECRET: optional,
  FISCAL_DOCS_ENCRYPTION_KEYS: optional,
  S3_ENDPOINT: optional,
  SUPERFRETE_API_BASE: sandboxSuperFreteApiBase,
  DADOSJAH_API_BASE: optional,
  SENTRY_DSN: forbidden(SENTRY_DSN_ONLY_IN_PUBLIC_TIERS),
});

export type AppEnv = z.infer<(typeof tierSchemas)[AppTier]> | z.infer<typeof devOfflineDemoSchema>;

type EnvSource = Record<string, string | undefined>;

function fail(problems: string[]): never {
  throw new InfrastructureError(
    `Configuração de ambiente inválida:\n${problems.map((p) => `  - ${p}`).join('\n')}`,
  );
}

const MIN_PUBLIC_SECRET_LENGTH = 32;
const PLACEHOLDER_PATTERN = /^(changeme|replace[-_]?me|placeholder|your[-_]|xxx+)$/i;
// Bloqueia marcadores de template (como change-me-to-a-long-random-string) só em segredos para não rejeitar URLs/e-mails com "example"
const SECRET_PLACEHOLDER_MARKER = /change[-_]?me|replace[-_]?me|placeholder|example|your[-_]|xxx|dummy|dev-secret/i;
const SECRET_SETTING_NAME = /(SECRET|PASSWORD|TOKEN|KEYS?)(_|$)/;
const PUBLIC_SECRET_KEYS = [
  'JWT_SECRET',
  'CRON_SECRET',
  'ABACATEPAY_WEBHOOK_SECRET',
  'SUPERFRETE_WEBHOOK_SECRET',
  'ORIGIN_VERIFY_SECRET',
] as const;

function validatePublicTierContract(tier: 'staging' | 'production', source: EnvSource, problems: string[]): void {
  for (const [name, raw] of Object.entries(source)) {
    const value = blankAsUnset(raw);
    if (typeof value !== 'string') continue;

    if (name.startsWith('REMOTE_PREVIEW_')) {
      problems.push(`${name}: não permitido em APP_ENV=${tier}`);
    }
    const isSecretSetting = !name.startsWith('NEXT_PUBLIC_') && SECRET_SETTING_NAME.test(name);
    if (PLACEHOLDER_PATTERN.test(value) || (isSecretSetting && SECRET_PLACEHOLDER_MARKER.test(value))) {
      problems.push(`${name}: valor placeholder não permitido em APP_ENV=${tier}`);
    }
  }

  for (const secretKey of PUBLIC_SECRET_KEYS) {
    const val = blankAsUnset(source[secretKey]);
    if (typeof val === 'string' && val.length < MIN_PUBLIC_SECRET_LENGTH) {
      problems.push(`${secretKey}: precisa ter ao menos ${MIN_PUBLIC_SECRET_LENGTH} caracteres em APP_ENV=${tier}`);
    }
  }

  if (tier === 'production') {
    const abacateKey = blankAsUnset(source.ABACATEPAY_API_KEY);
    if (typeof abacateKey === 'string' && abacateKey.startsWith('abc_dev_')) {
      problems.push('ABACATEPAY_API_KEY: chave de desenvolvimento (abc_dev_) não permitida em produção');
    }

    const allowlist = blankAsUnset(source.ADMIN_IP_ALLOWLIST);
    if (typeof allowlist === 'string') {
      const ips = allowlist.split(',').map((ip) => ip.trim()).filter(Boolean);
      const isLoopback = (ip: string) =>
        ip === '127.0.0.1' || ip === '::1' || /^127(\.\d{1,3}){3}\/(?:[89]|[12]\d|3[0-2])$/.test(ip) || ip === '::1/128';
      if (ips.length > 0 && ips.every(isLoopback)) {
        problems.push('ADMIN_IP_ALLOWLIST: apenas loopback não permitido em produção');
      }
      // Falha no boot porque CIDR inválido seria ignorado em runtime, trancando o admin fora
      const badRanges = ips.filter((ip) => ip.includes('/') && !isValidAllowlistCidr(ip));
      if (badRanges.length > 0) {
        problems.push(`ADMIN_IP_ALLOWLIST: faixa inválida ou larga demais (${badRanges.join(', ')})`);
      }
    }
  }
}

export function listActiveMocks(source: EnvSource = process.env): string[] {
  return Object.entries(source)
    .filter(([name, value]) => name.startsWith('MOCK_') && blankAsUnset(value) !== undefined)
    .map(([name]) => name)
    .sort();
}

export function isOfflineDemoEnabled(source: EnvSource = process.env): boolean {
  return source.APP_ENV === 'dev' && blankAsUnset(source.OFFLINE_DEMO) === '1';
}

export function parseEnv(source: EnvSource = process.env): AppEnv {
  const tier = tierSchema.safeParse(source.APP_ENV);
  if (!tier.success) {
    fail([`APP_ENV: ${tier.error.issues[0]?.message ?? 'inválido'}`]);
  }

  const problems: string[] = [];
  const rawOfflineDemo = blankAsUnset(source.OFFLINE_DEMO);
  if (tier.data !== 'dev' && rawOfflineDemo !== undefined) {
    problems.push(`OFFLINE_DEMO: ${OFFLINE_DEMO_ONLY_IN_DEV}`);
  } else if (tier.data === 'dev' && rawOfflineDemo !== undefined && rawOfflineDemo !== '1') {
    problems.push('OFFLINE_DEMO: valor aceito é "1" (ou deixe vazio para desativar)');
  }

  const offlineDemo = tier.data === 'dev' && rawOfflineDemo === '1';
  if (tier.data !== 'test' && !offlineDemo) {
    for (const [name, value] of Object.entries(source)) {
      if (name.startsWith('MOCK_') && blankAsUnset(value) !== undefined) {
        problems.push(`${name}: mocks só são permitidos em APP_ENV=test ou em APP_ENV=dev com OFFLINE_DEMO=1`);
      }
    }
  }

  if (tier.data === 'staging' || tier.data === 'production') {
    validatePublicTierContract(tier.data, source, problems);
  }

  const schema = offlineDemo ? devOfflineDemoSchema : tierSchemas[tier.data];
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    problems.push(...parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`));
  }
  if (problems.length > 0 || !parsed.success) fail(problems);
  return parsed.data;
}

// Lê APP_ENV a cada chamada (sem cache) em modo fail-closed para nunca servir sob tier inferido
export function getTier(): AppTier {
  const tier = tierSchema.safeParse(process.env.APP_ENV);
  if (!tier.success) fail([`APP_ENV: ${tier.error.issues[0]?.message ?? 'inválido'}`]);
  return tier.data;
}

// Fail-closed sem fallback para localhost porque links absolutos e assets de e-mail precisam ser alcançáveis
export function publicAppUrl(): string {
  const value = blankAsUnset(process.env.NEXT_PUBLIC_APP_URL);
  if (typeof value !== 'string') fail(['NEXT_PUBLIC_APP_URL: obrigatório']);
  return value.trim().replace(/\/+$/, '');
}

export function isSandboxTier(): boolean {
  return getTier() !== 'production';
}

// Gate único de mocks em runtime: só ativa em APP_ENV=test ou em APP_ENV=dev com OFFLINE_DEMO=1
export function isMockEnabled(name: `MOCK_${string}`): boolean {
  const allowed = process.env.APP_ENV === 'test' || isOfflineDemoEnabled();
  return allowed && blankAsUnset(process.env[name]) !== undefined;
}

export function pixExpiresInSeconds(): number {
  const raw = blankAsUnset(process.env.PIX_EXPIRES_IN_SECONDS);
  return typeof raw === 'string' ? Number.parseInt(raw, 10) : PIX_DEFAULT_EXPIRES_IN_SECONDS;
}

export function mockOtp(): string | undefined {
  return isMockEnabled('MOCK_OTP') ? process.env.MOCK_OTP!.trim() : undefined;
}
