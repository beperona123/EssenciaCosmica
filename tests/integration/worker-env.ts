/**
 * `setupFiles` entry (runs before `@/prisma/db` and `@/lib/redis` are imported): points this Jest
 * worker at its own database clone and Redis key prefix (test-integration-parallel-isolation).
 * `tests/integration/global-setup.ts` creates the clones before any worker starts.
 */
import { integrationWorkerId, redisKeyPrefix, workerDatabaseUrl } from '../../scripts/lib/integrationWorkers';

const workerId = integrationWorkerId(process.env);
// The worktree's own test database, kept aside so a second test file in the same worker never
// derives `<db>_w1_w1`.
process.env.INTEGRATION_BASE_DATABASE_URL ??= process.env.DATABASE_URL;
process.env.DATABASE_URL = workerDatabaseUrl(process.env.INTEGRATION_BASE_DATABASE_URL!, workerId);
process.env.REDIS_KEY_PREFIX = redisKeyPrefix(workerId);
