/**
 * Pre-deploy environment contract check (`railway-production-env-contract`).
 *
 *   npm run env:check
 *
 * Validates `process.env` using `parseEnv` and prints only variable names and
 * validation reasons on failure — never secret values.
 */
import 'dotenv/config';
import { parseEnv } from '../src/lib/env';

export function runEnvCheck(
  env: NodeJS.ProcessEnv = process.env,
  writeError: (line: string) => void = (line) => console.error(line),
): number {
  try {
    parseEnv(env);
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    writeError(message);
    return 1;
  }
}

const isCli = typeof process.argv[1] === 'string' && /env-check(?:\.[cm]?[jt]s)?$/.test(process.argv[1]);
if (isCli) {
  process.exit(runEnvCheck());
}
