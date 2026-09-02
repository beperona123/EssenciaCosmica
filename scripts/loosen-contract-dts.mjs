// Post-processes src/prisma/contract.d.ts after `prisma contract emit`.
//
// This @prisma/orm-postgres RC types timestamp/numeric *write* inputs with
// branded codec types (TimestampString<P>, Numeric<P,S>) that application code
// never constructs. The pg/timestamp-string and pg/numeric codecs accept plain
// string / number / Date at runtime, so we alias those two brands to their base
// primitives. Everything else in the generated file is left untouched.
//
// Wired into the `contract:emit` npm script so a regenerate stays consistent.

import { readFileSync, writeFileSync } from 'node:fs';

const FILE = new URL('../src/prisma/contract.d.ts', import.meta.url);
const MARKER = '// LOOSENED (see scripts/loosen-contract-dts.mjs)';

let src = readFileSync(FILE, 'utf8');

if (src.includes(MARKER)) {
  console.log('contract.d.ts already loosened — nothing to do.');
  process.exit(0);
}

const importBlockRe = /import type \{([^}]*)\} from '@prisma\/orm-postgres\/target\/codec-types';/;
const m = src.match(importBlockRe);
if (!m) {
  console.error('loosen-contract-dts: could not find the codec-types import block; aborting.');
  process.exit(1);
}

const kept = m[1]
  .split(',')
  .map((s) => s.trim())
  .filter((s) => s && s !== 'Numeric' && s !== 'TimestampString');

const replacement =
  `import type {\n  ${kept.join(',\n  ')},\n} from '@prisma/orm-postgres/target/codec-types';\n\n` +
  `${MARKER}: the RC types timestamp/numeric write inputs as branded codec\n` +
  `// types the app never constructs; the string codecs accept plain\n` +
  `// string / number / Date at runtime. Aliased to base primitives.\n` +
  `type TimestampString<_P = unknown> = string | Date;\n` +
  `type Numeric<_P = unknown, _S = unknown> = string | number;`;

src = src.replace(importBlockRe, replacement);
writeFileSync(FILE, src);
console.log('contract.d.ts loosened (TimestampString, Numeric).');
