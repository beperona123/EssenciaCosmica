import {
  isRemotePreviewEnabled,
  mintRemotePreviewToken,
  verifyRemotePreviewToken,
} from './remote-preview-gate';

const ORIGINAL_MODE = process.env.REMOTE_PREVIEW_MODE;
const ORIGINAL_PASSCODE = process.env.REMOTE_PREVIEW_PASSCODE;

function restoreEnv(key: string, original: string | undefined) {
  if (original === undefined) {
    delete process.env[key];
  } else {
    process.env[key] = original;
  }
}

afterEach(() => {
  restoreEnv('REMOTE_PREVIEW_MODE', ORIGINAL_MODE);
  restoreEnv('REMOTE_PREVIEW_PASSCODE', ORIGINAL_PASSCODE);
});

describe('isRemotePreviewEnabled', () => {
  it('is false when REMOTE_PREVIEW_MODE is unset', () => {
    delete process.env.REMOTE_PREVIEW_MODE;
    expect(isRemotePreviewEnabled()).toBe(false);
  });

  it('is false for any value other than the exact string "1"', () => {
    process.env.REMOTE_PREVIEW_MODE = 'true';
    expect(isRemotePreviewEnabled()).toBe(false);
  });

  it('is true when REMOTE_PREVIEW_MODE is "1"', () => {
    process.env.REMOTE_PREVIEW_MODE = '1';
    expect(isRemotePreviewEnabled()).toBe(true);
  });
});

describe('mintRemotePreviewToken', () => {
  it('returns a token when the passcode matches REMOTE_PREVIEW_PASSCODE', async () => {
    process.env.REMOTE_PREVIEW_PASSCODE = 'correct-horse';
    const token = await mintRemotePreviewToken('correct-horse');
    expect(typeof token).toBe('string');
  });

  it('returns null when the passcode does not match', async () => {
    process.env.REMOTE_PREVIEW_PASSCODE = 'correct-horse';
    const token = await mintRemotePreviewToken('wrong-guess');
    expect(token).toBeNull();
  });

  it('returns null when REMOTE_PREVIEW_PASSCODE is unset', async () => {
    delete process.env.REMOTE_PREVIEW_PASSCODE;
    const token = await mintRemotePreviewToken('anything');
    expect(token).toBeNull();
  });
});

describe('verifyRemotePreviewToken', () => {
  it('accepts a token minted by mintRemotePreviewToken with the same passcode', async () => {
    process.env.REMOTE_PREVIEW_PASSCODE = 'correct-horse';
    const token = await mintRemotePreviewToken('correct-horse');
    expect(await verifyRemotePreviewToken(token ?? undefined)).toBe(true);
  });

  it('rejects undefined', async () => {
    expect(await verifyRemotePreviewToken(undefined)).toBe(false);
  });

  it('rejects a malformed token', async () => {
    process.env.REMOTE_PREVIEW_PASSCODE = 'correct-horse';
    expect(await verifyRemotePreviewToken('not-a-real-token')).toBe(false);
  });

  it('rejects a token minted under a different passcode', async () => {
    process.env.REMOTE_PREVIEW_PASSCODE = 'correct-horse';
    const token = await mintRemotePreviewToken('correct-horse');

    process.env.REMOTE_PREVIEW_PASSCODE = 'a-different-passcode';
    expect(await verifyRemotePreviewToken(token ?? undefined)).toBe(false);
  });

  it('rejects an expired token', async () => {
    process.env.REMOTE_PREVIEW_PASSCODE = 'correct-horse';
    const { SignJWT } = await import('jose');
    const secret = new TextEncoder().encode(process.env.REMOTE_PREVIEW_PASSCODE);
    const expired = await new SignJWT({ preview: true })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt(Math.floor(Date.now() / 1000) - 120)
      .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
      .sign(secret);

    expect(await verifyRemotePreviewToken(expired)).toBe(false);
  });
});
