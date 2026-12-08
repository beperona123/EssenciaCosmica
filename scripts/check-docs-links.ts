import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPublicDocs } from './lib/docsLinkCheck';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(currentDir, '..');
const violations = checkPublicDocs(repoRoot);

if (violations.length > 0) {
  console.error(`✖ docs:check found ${violations.length} issue(s):`);
  for (const v of violations) {
    console.error(`  ${v.file}:${v.line} [${v.kind}] ${v.message}`);
  }
  process.exit(1);
}

console.log('✔ docs:check passed: all public doc links, paths, and npm scripts are valid.');
