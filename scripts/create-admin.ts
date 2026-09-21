/**
 * Non-destructive admin account provisioning.
 *
 *   npm run admin:create -- --name "Nome" --email admin@example.com --password "Senha123!"
 *
 * Creates exactly one `ADMIN` user and refuses (no write at all) if the email
 * already belongs to an existing user. Unlike `npm run seed`, this never
 * TRUNCATEs or touches any other row/table — the documented way to provision
 * an admin account in any environment, including production.
 */
import 'dotenv/config';
import { parseArgs } from 'node:util';
import crypto from 'node:crypto';
import { db } from '../src/prisma/db';
import { hashPassword } from '../src/lib/auth/password';

async function main() {
  const { values } = parseArgs({
    options: {
      name: { type: 'string' },
      email: { type: 'string' },
      password: { type: 'string' },
    },
  });

  const { name, email, password } = values;
  if (!name || !email || !password) {
    console.error(
      [
        "Usage: npm run admin:create -- --name 'Nome' --email admin@example.com --password 'Senha123!'",
        '',
        "Use single quotes ('...') around --name and --password, not double quotes (\"...\"): double",
        'quotes still let bash expand a `$name` inside the value, which can silently truncate a',
        'password containing "$" instead of erroring.',
      ].join('\n'),
    );
    process.exitCode = 1;
    return;
  }

  const normalizedEmail = email.trim().toLowerCase();

  const existingUser = await db.orm.public.User.where({ email: normalizedEmail }).first();
  if (existingUser) {
    console.error(`\nCreate admin failed: a user with email "${normalizedEmail}" already exists.`);
    process.exitCode = 1;
    return;
  }

  const admin = await db.orm.public.User.create({
    id: crypto.randomUUID(),
    name,
    email: normalizedEmail,
    passwordHash: await hashPassword(password),
    role: 'ADMIN',
    authProvider: 'local',
    updatedAt: new Date(),
  });

  console.log(`\nAdmin user created: ${admin.email} (id: ${admin.id}).`);
}

main()
  .catch((err) => {
    console.error('\ncreate-admin failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.close();
  });
