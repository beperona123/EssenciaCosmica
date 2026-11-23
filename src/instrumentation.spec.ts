/**
 * `instrumentation.ts` is compiled for the Node and the Edge runtime. The
 * Sentry-facing work lives in Node-only modules reached through a dynamic
 * import behind the runtime check, so the Edge bundle never carries it.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const mockReportRequestError = jest.fn();
jest.mock('./lib/monitoring/onRequestError', () => ({
  reportRequestError: (...args: unknown[]) => mockReportRequestError(...args),
}));
jest.mock('./instrumentation-node', () => ({ registerNode: jest.fn() }));

import { onRequestError } from './instrumentation';

const request = { path: '/x?secret=1', method: 'GET', headers: {} };
const context = {
  routerKind: 'App Router',
  routePath: '/x',
  routeType: 'render',
  renderSource: 'react-server-components',
  revalidateReason: undefined,
  renderType: 'dynamic',
} as const;

describe('onRequestError', () => {
  const runtime = process.env.NEXT_RUNTIME;
  beforeEach(() => mockReportRequestError.mockReset());
  afterEach(() => {
    if (runtime === undefined) delete process.env.NEXT_RUNTIME;
    else process.env.NEXT_RUNTIME = runtime;
  });

  it('hands the error to our reporter on the Node runtime', async () => {
    process.env.NEXT_RUNTIME = 'nodejs';
    const error = new Error('boom');

    await onRequestError(error, request, context);

    expect(mockReportRequestError).toHaveBeenCalledWith(error, request, context);
  });

  it('does nothing on the Edge runtime', async () => {
    process.env.NEXT_RUNTIME = 'edge';

    await onRequestError(new Error('boom'), request, context);

    expect(mockReportRequestError).not.toHaveBeenCalled();
  });

  it('never throws, even when the reporter fails to load or throws', async () => {
    process.env.NEXT_RUNTIME = 'nodejs';
    mockReportRequestError.mockImplementation(() => {
      throw new Error('reporter down');
    });

    await expect(onRequestError(new Error('boom'), request, context)).resolves.toBeUndefined();
  });

  it('imports nothing statically: the Edge bundle must not reach the SDK', () => {
    const source = readFileSync(join(__dirname, 'instrumentation.ts'), 'utf8');

    expect(source).not.toMatch(/^import\s+(?!type\b)/m);
    expect(source).not.toMatch(/@sentry\//);
  });
});
