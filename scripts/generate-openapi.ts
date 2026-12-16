import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildOpenApiDocument } from '../src/lib/openapi/document';
import { findUndocumentedOperations } from '../src/lib/openapi/routeDiscovery';
import { toYaml } from '../src/lib/openapi/yaml';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(currentDir, '..');
const outputPath = path.join(repoRoot, 'docs', 'openapi.yaml');
const checkMode = process.argv.includes('--check');

const doc = buildOpenApiDocument();
const missing = findUndocumentedOperations(repoRoot, doc.paths);

if (missing.length > 0) {
  console.error(`✖ openapi: found ${missing.length} undocumented API handler(s):`);
  for (const item of missing) {
    console.error(`  - ${item}`);
  }
  process.exit(1);
}

const yamlContent = toYaml(doc as unknown as Record<string, unknown>);

if (checkMode) {
  if (!fs.existsSync(outputPath)) {
    console.error('✖ openapi:check failed: docs/openapi.yaml does not exist. Run `npm run openapi:generate`.');
    process.exit(1);
  }
  const existing = fs.readFileSync(outputPath, 'utf8');
  if (existing !== yamlContent) {
    console.error('✖ openapi:check failed: docs/openapi.yaml is out of date. Run `npm run openapi:generate`.');
    process.exit(1);
  }
  const opCount = Object.values(doc.paths).reduce((acc, item) => acc + Object.keys(item).length, 0);
  console.log(`✔ openapi:check passed (${Object.keys(doc.paths).length} paths, ${opCount} operations).`);
} else {
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, yamlContent, 'utf8');
  const opCount = Object.values(doc.paths).reduce((acc, item) => acc + Object.keys(item).length, 0);
  console.log(`✔ Generated docs/openapi.yaml (${Object.keys(doc.paths).length} paths, ${opCount} operations).`);
}
