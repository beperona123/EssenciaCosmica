import { SignJWT, jwtVerify } from 'jose';

// Gate opcional de preview remoto sem cache de env; assina o JWT com o próprio passcode para que trocá-lo revogue tokens antigos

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
