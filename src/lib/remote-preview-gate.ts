import { SignJWT, jwtVerify } from 'jose';

/**
 * `remote-preview-access`: an opt-in passcode gate for reaching the local dev server
 * through a public tunnel (see `scripts/dev-remote.ts`). Reads `process.env` fresh on
 * every call — no module-level caching — so env-var-mutating test setups stay simple,
 * matching `admin-ip-allowlist.ts`'s pattern.
 *
 * The token is signed with the configured passcode itself as the HMAC secret: anyone
 * who can mint a valid token already knows the passcode, and rotating the passcode
 * automatically invalidates every previously issued token (the secret changed).
 */

const PREVIEW_CLAIM = 'preview';
const TOKEN_TTL = '12h';

export function isRemotePreviewEnabled(): boolean {
  return process.env.REMOTE_PREVIEW_MODE === '1';
}

export async function mintRemotePreviewToken(passcode: string): Promise<string | null> {
  const configured = process.env.REMOTE_PREVIEW_PASSCODE;
  if (!configured || passcode !== configured) return null;

  const secret = new TextEncoder().encode(configured);
  return new SignJWT({ [PREVIEW_CLAIM]: true })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(TOKEN_TTL)
    .sign(secret);
}

export async function verifyRemotePreviewToken(token: string | undefined): Promise<boolean> {
  if (!token) return false;

  const configured = process.env.REMOTE_PREVIEW_PASSCODE;
  if (!configured) return false;

  try {
    const secret = new TextEncoder().encode(configured);
    const { payload } = await jwtVerify(token, secret);
    return payload[PREVIEW_CLAIM] === true;
  } catch {
    return false;
  }
}
