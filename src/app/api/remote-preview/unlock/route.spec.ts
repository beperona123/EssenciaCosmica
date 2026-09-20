const mockCookieStore = { set: jest.fn() };
jest.mock('next/headers', () => ({
  cookies: jest.fn(() => Promise.resolve(mockCookieStore)),
}));

jest.mock('next/server', () => {
  class MockNextResponse {
    body: unknown;
    status: number;
    constructor(body?: unknown, init?: { status?: number }) {
      this.body = body;
      this.status = init?.status ?? 200;
    }
    static json(body: unknown, init?: { status?: number }) {
      return new MockNextResponse(body, init);
    }
  }
  return { NextResponse: MockNextResponse };
});

import { POST } from './route';

function makeRequest(body: unknown) {
  return {
    json: async () => body,
  } as unknown as Parameters<typeof POST>[0];
}

const ORIGINAL_PASSCODE = process.env.REMOTE_PREVIEW_PASSCODE;

afterEach(() => {
  jest.clearAllMocks();
  if (ORIGINAL_PASSCODE === undefined) {
    delete process.env.REMOTE_PREVIEW_PASSCODE;
  } else {
    process.env.REMOTE_PREVIEW_PASSCODE = ORIGINAL_PASSCODE;
  }
});

describe('POST /api/remote-preview/unlock', () => {
  it('sets a remotePreview cookie and returns success for the correct passcode', async () => {
    process.env.REMOTE_PREVIEW_PASSCODE = 'correct-horse';

    const res = (await POST(makeRequest({ passcode: 'correct-horse' }))) as unknown as {
      status: number;
      body: unknown;
    };

    expect(res.status).toBe(200);
    expect(mockCookieStore.set).toHaveBeenCalledWith(
      'remotePreview',
      expect.any(String),
      expect.objectContaining({ httpOnly: true, sameSite: 'strict' }),
    );
  });

  it('returns 401 and sets no cookie for an incorrect passcode', async () => {
    process.env.REMOTE_PREVIEW_PASSCODE = 'correct-horse';

    const res = (await POST(makeRequest({ passcode: 'wrong-guess' }))) as unknown as {
      status: number;
    };

    expect(res.status).toBe(401);
    expect(mockCookieStore.set).not.toHaveBeenCalled();
  });

  it('returns a validation error for a malformed body', async () => {
    process.env.REMOTE_PREVIEW_PASSCODE = 'correct-horse';

    const res = (await POST(makeRequest({ passcode: '' }))) as unknown as { status: number };

    expect(res.status).toBe(400);
    expect(mockCookieStore.set).not.toHaveBeenCalled();
  });
});
