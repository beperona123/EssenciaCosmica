/**
 * @jest-environment node
 */
import path from 'node:path';
import { buildOpenApiDocument } from './document';
import { discoverApiRoutes, findUndocumentedOperations } from './routeDiscovery';
import { toYaml } from './yaml';

describe('OpenAPI 3.1 generator', () => {
  const repoRoot = path.resolve(process.cwd());

  it('produces a valid OpenAPI 3.1.0 document with Zod-derived schemas', () => {
    const doc = buildOpenApiDocument();

    expect(doc.openapi).toBe('3.1.0');
    expect(doc.info.title).toContain('Essência Cósmica');
    expect(doc.servers).toEqual([{ url: '/', description: 'Servidor atual (mesma origem)' }]);
    expect(Object.keys(doc.components.securitySchemes)).toEqual(
      expect.arrayContaining([
        'customerCookieAuth',
        'adminCookieAuth',
        'cronSecretAuth',
        'abacatepayWebhookSignature',
        'superfreteWebhookSecret',
      ]),
    );
    expect(doc.components.schemas.CreateOrderRequest).toBeDefined();
    expect(doc.components.schemas.ProductCreateRequest).toBeDefined();
    expect(doc.components.schemas.ErrorResponse).toBeDefined();
  });

  it('documents 100% of route handlers discovered under src/app/api/**', () => {
    const doc = buildOpenApiDocument();
    const discovered = discoverApiRoutes(repoRoot);
    const missing = findUndocumentedOperations(repoRoot, doc.paths);

    expect(discovered.length).toBeGreaterThanOrEqual(77);
    expect(missing).toEqual([]);
  });

  it('serializes deterministically to YAML', () => {
    const doc = buildOpenApiDocument();
    const first = toYaml(doc as unknown as Record<string, unknown>);
    const second = toYaml(doc as unknown as Record<string, unknown>);

    expect(first).toBe(second);
    expect(first).toContain('openapi: "3.1.0"');
    expect(first).toContain('/api/openapi.json:');
  });
});
