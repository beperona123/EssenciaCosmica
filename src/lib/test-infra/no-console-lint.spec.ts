/**
 * @jest-environment node
 */
jest.mock('@/prisma/db', () => ({}));

import { ESLint } from 'eslint';
import path from 'path';

describe('Server code logging ESLint rule', () => {
  it('fails with no-console when console.error is used directly in a service file', async () => {
    const eslint = new ESLint();
    const serviceCode = `
import { db } from '@/prisma/db';

export function testLog() {
  console.error('direto sem log module');
}
`;
    const results = await eslint.lintText(serviceCode, {
      filePath: path.resolve(process.cwd(), 'src/services/test-sample.service.ts'),
    });

    expect(results).toHaveLength(1);
    const result = results[0];
    const noConsoleErrors = result.messages.filter((m) => m.ruleId === 'no-console');
    expect(noConsoleErrors.length).toBeGreaterThan(0);
    expect(noConsoleErrors[0].severity).toBe(2); // 2 = error
  });
});
