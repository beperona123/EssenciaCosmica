/**
 * @jest-environment node
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'dotenv';
import { parseEnv } from '../../src/lib/env';

// Guard for `.env.ci` (openspec fix-ci-env-test-stale-storage-vars): CI copies this committed file to
// `.env.test` instead of reading a secret, so it must carry fake values only and every variable the
// code needs to run in the test tier. The required list comes from the app's own env schema
// (`src/lib/env.ts`), never from a list kept here, so a renamed or new variable fails this spec
// instead of the weekly CI run.
const ENV_CI = path.join(__dirname, '../../.env.ci');

const MOCK_FLAG = /^MOCK_/;

describe('.env.ci', () => {
  const env = parse(readFileSync(ENV_CI, 'utf8'));

  it('is a valid test-tier environment', () => {
    expect(env.APP_ENV).toBe('test');
    expect(() => parseEnv(env)).not.toThrow();
  });

  it('carries every provider credential, webhook secret and cron secret the code reads before a MOCK_* flag short-circuits it', () => {
    // The dev tier requires them all: `s3.service.ts` config() checks R2_* before MOCK_S3 (the incident this guards).
    // MOCK_* are test-tier only, so they are dropped before validating under another tier.
    const withoutMocks = Object.fromEntries(Object.entries(env).filter(([name]) => !MOCK_FLAG.test(name)));
    expect(() => parseEnv({ ...withoutMocks, APP_ENV: 'dev' })).not.toThrow();
  });

  it('reaches the job services (Postgres `db`, Redis `redis`) and holds fake values only', () => {
    const database = new URL(env.DATABASE_URL);
    expect(database.hostname).toBe('db');
    expect(database.pathname).toBe('/testdb');
    expect(new URL(env.REDIS_URL).hostname).toBe('redis');
    expect(env.NEXT_PUBLIC_APP_URL).toMatch(/^http:\/\/localhost:\d+$/);
    // No value may be a real-looking credential: every secret-named value says it is fake.
    for (const [name, value] of Object.entries(env)) {
      if (/(SECRET|PASSWORD|TOKEN|KEYS?)(_|$)/.test(name) && !name.startsWith('NEXT_PUBLIC_')) {
        expect({ name, fake: /fake|test|dummy|ci-/i.test(value) }).toEqual({ name, fake: true });
      }
    }
  });
});
